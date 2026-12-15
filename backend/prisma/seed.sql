-- seed.sql
-- Functions, triggers, constraints and indexes that are not expressed in schema.prisma.
-- Reflects the full migration history up to 20261214193847.
-- Safe to run multiple times (idempotent).

-- ── Extension required by the class_period exclusion constraint ───────────────
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ── Case-insensitive unique email ─────────────────────────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS app_user_email_uq ON app_user (lower(email));

-- ── No overlapping class periods ──────────────────────────────────────────────
DO $outer$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'class_period_no_overlap'
    ) THEN
        ALTER TABLE class_period ADD CONSTRAINT class_period_no_overlap
            EXCLUDE USING gist (
                tsrange(DATE '2000-01-01' + start_time, DATE '2000-01-01' + end_time) WITH &&
            );
    END IF;
END $outer$;

-- ── lock_resource ─────────────────────────────────────────────────────────────
-- Serialises concurrent changes that affect the same resource.
CREATE OR REPLACE FUNCTION lock_resource(p_resource_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM 1 FROM resource WHERE id = p_resource_id FOR NO KEY UPDATE;
END $$;

-- ── resource_capacity ─────────────────────────────────────────────────────────
-- Units that can be booked at once. NULL = not reservable on its own.
CREATE OR REPLACE FUNCTION resource_capacity(p_resource_id bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN is_out_of_service THEN 0 ELSE 1 END::bigint
      FROM room
     WHERE resource_id = p_resource_id
    UNION ALL
    SELECT e.unit_count - e.out_of_service_count
      FROM external_resource e
     WHERE e.resource_id = p_resource_id
$$;

-- ── user_access ───────────────────────────────────────────────────────────────
-- NULL = the user cannot reserve or request this resource.
CREATE OR REPLACE FUNCTION user_access(p_user_id bigint, p_resource_id bigint) RETURNS access_level
LANGUAGE sql STABLE AS $$
    SELECT m.access
      FROM app_user u
      JOIN permission_matrix m ON m.role = u.role
      JOIN (SELECT resource_id, permission FROM room
            UNION ALL
            SELECT resource_id, permission FROM external_resource) r
        ON r.permission = m.permission
     WHERE u.id = p_user_id
       AND r.resource_id = p_resource_id
$$;

-- ── check_availability ────────────────────────────────────────────────────────
-- Fails if an approved reservation pushes any of its periods over capacity.
CREATE OR REPLACE FUNCTION check_availability(p_reservation_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    v_res    reservation%ROWTYPE;
    v_period bigint;
BEGIN
    SELECT * INTO v_res FROM reservation WHERE id = p_reservation_id;
    IF v_res.status <> 'Aproved' THEN
        RETURN;
    END IF;

    PERFORM lock_resource(v_res.resource_id);

    SELECT mine.scheduled_period_id INTO v_period
      FROM reservation_scheduled_period mine
      JOIN reservation_scheduled_period other
        ON other.scheduled_period_id = mine.scheduled_period_id
      JOIN reservation o
        ON o.id = other.reservation_id
       AND o.resource_id = v_res.resource_id
       AND o.status = 'Aproved'
     WHERE mine.reservation_id = p_reservation_id
     GROUP BY mine.scheduled_period_id
    HAVING SUM(o.quantity) > resource_capacity(v_res.resource_id)
     LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'Resource % is not available in scheduled period %',
            v_res.resource_id, v_period USING ERRCODE = 'check_violation';
    END IF;
END $$;

-- ── Reservation requests: created Open, answered once, by a Secretary ─────────
CREATE OR REPLACE FUNCTION trg_request_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'Open' THEN
            RAISE EXCEPTION 'A new request must be Open'
                USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;

    IF OLD.status <> 'Open' THEN
        RAISE EXCEPTION 'Request % has already been answered', OLD.id
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.requester_id <> OLD.requester_id THEN
        RAISE EXCEPTION 'The requester cannot be changed'
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status <> 'Open' THEN
        IF NOT EXISTS (SELECT 1 FROM app_user
                        WHERE id = NEW.answered_by_id AND role = 'Secretary') THEN
            RAISE EXCEPTION 'Only a Secretary can answer a request'
                USING ERRCODE = 'check_violation';
        END IF;
        NEW.answered_at := now();
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS reservation_request_guard ON reservation_request;
CREATE TRIGGER reservation_request_guard
    BEFORE INSERT OR UPDATE ON reservation_request
    FOR EACH ROW EXECUTE FUNCTION trg_request_guard();

-- The answer is copied to every pending reservation in the request.
-- If any of them no longer fits, the whole approval is rolled back.
CREATE OR REPLACE FUNCTION trg_request_answered() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE reservation
       SET status = NEW.status::text::reservation_status
     WHERE reservation_request_id = NEW.id
       AND status = 'AwaitingAproval';
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS reservation_request_answered ON reservation_request;
CREATE TRIGGER reservation_request_answered
    AFTER UPDATE OF status ON reservation_request
    FOR EACH ROW WHEN (NEW.status <> 'Open')
    EXECUTE FUNCTION trg_request_answered();

-- ── Reservations: permissions and status rules ────────────────────────────────
-- If any resource in a booking needs approval, the whole booking goes into one
-- request. Resources reservable directly are allowed inside a request and follow
-- the request answer like the rest.
CREATE OR REPLACE FUNCTION trg_reservation_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_access         access_level;
    v_request_status reservation_request_status;
    v_expected       text;
BEGIN
    IF NEW.reservation_request_id IS NOT NULL THEN
        SELECT status INTO v_request_status
          FROM reservation_request
         WHERE id = NEW.reservation_request_id
           FOR SHARE;
    END IF;

    IF TG_OP = 'INSERT' THEN
        PERFORM lock_resource(NEW.resource_id);
        v_access := user_access(NEW.user_id, NEW.resource_id);

        IF v_access IS NULL THEN
            RAISE EXCEPTION 'User % may not reserve or request resource %',
                NEW.user_id, NEW.resource_id USING ERRCODE = 'insufficient_privilege';
        END IF;
        IF NEW.quantity > resource_capacity(NEW.resource_id) THEN
            RAISE EXCEPTION 'Resource % is out of service or has too few units',
                NEW.resource_id USING ERRCODE = 'check_violation';
        END IF;

        IF NEW.reservation_request_id IS NOT NULL THEN
            IF v_request_status <> 'Open' THEN
                RAISE EXCEPTION 'Cannot add to an answered request'
                    USING ERRCODE = 'check_violation';
            END IF;
            NEW.status := 'AwaitingAproval';
        ELSIF v_access = 'DIRECT' THEN
            NEW.status := 'Aproved';
        ELSE
            RAISE EXCEPTION 'This reservation requires a reservation request'
                USING ERRCODE = 'insufficient_privilege';
        END IF;
        RETURN NEW;
    END IF;

    IF (NEW.resource_id, NEW.user_id, NEW.reservation_request_id, NEW.quantity)
       IS DISTINCT FROM
       (OLD.resource_id, OLD.user_id, OLD.reservation_request_id, OLD.quantity) THEN
        RAISE EXCEPTION 'Only the status of a reservation can be changed'
            USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF NEW.reservation_request_id IS NULL THEN
            IF NEW.status = 'AwaitingAproval' THEN
                RAISE EXCEPTION 'A direct reservation cannot await approval'
                    USING ERRCODE = 'check_violation';
            END IF;
        ELSE
            v_expected := CASE v_request_status
                              WHEN 'Open' THEN 'AwaitingAproval'
                              ELSE v_request_status::text
                          END;
            IF NEW.status::text <> v_expected THEN
                RAISE EXCEPTION 'Reservation status must follow its request'
                    USING ERRCODE = 'check_violation';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS reservation_guard ON reservation;
CREATE TRIGGER reservation_guard
    BEFORE INSERT OR UPDATE ON reservation
    FOR EACH ROW EXECUTE FUNCTION trg_reservation_guard();

CREATE OR REPLACE FUNCTION trg_reservation_availability() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM check_availability(NEW.id);
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS reservation_availability ON reservation;
CREATE TRIGGER reservation_availability
    AFTER UPDATE OF status ON reservation
    FOR EACH ROW EXECUTE FUNCTION trg_reservation_availability();

-- ── Adding or changing the periods of a reservation ───────────────────────────
CREATE OR REPLACE FUNCTION trg_period_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_status reservation_request_status;
BEGIN
    SELECT q.status INTO v_status
      FROM reservation r
      JOIN reservation_request q ON q.id = r.reservation_request_id
     WHERE r.id = NEW.reservation_id
       FOR SHARE OF q;

    IF v_status <> 'Open' THEN
        RAISE EXCEPTION 'Periods cannot be changed after a request is answered'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS reservation_period_guard ON reservation_scheduled_period;
CREATE TRIGGER reservation_period_guard
    BEFORE INSERT OR UPDATE ON reservation_scheduled_period
    FOR EACH ROW EXECUTE FUNCTION trg_period_guard();

CREATE OR REPLACE FUNCTION trg_period_availability() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM check_availability(NEW.reservation_id);
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS reservation_period_availability ON reservation_scheduled_period;
CREATE TRIGGER reservation_period_availability
    AFTER INSERT OR UPDATE ON reservation_scheduled_period
    FOR EACH ROW EXECUTE FUNCTION trg_period_availability();

-- ── All reservations of a booking share the same request (or none) ────────────
-- Checked at commit time so booking items can be inserted in any order.
CREATE OR REPLACE FUNCTION trg_booking_uniform() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1
                 FROM reservation
                WHERE booking_id = NEW.booking_id
                  AND reservation_request_id IS DISTINCT FROM NEW.reservation_request_id) THEN
        RAISE EXCEPTION 'All reservations of a booking must belong to the same request'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS reservation_booking_uniform ON reservation;
CREATE CONSTRAINT TRIGGER reservation_booking_uniform
    AFTER INSERT ON reservation
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION trg_booking_uniform();
