-- =====================================================================
-- University resource management - PostgreSQL 13+
-- Booking checks assume the default READ COMMITTED isolation level.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
CREATE TYPE user_role AS ENUM ('Administrator', 'Secretary', 'Educator', 'Student');
CREATE TYPE resource_type AS ENUM ('Room', 'InternalResource', 'ExternalResource');
CREATE TYPE resource_permission AS ENUM (
    'DirectAll', 'StaffDirect_StudentReq', 'StaffDirectOnly',
    'SecDirect_AllReq', 'SecDirect_EduReq', 'SecDirectOnly'
);
CREATE TYPE access_level AS ENUM ('DIRECT', 'REQUEST');
CREATE TYPE reservation_status AS ENUM ('AwaitingAproval', 'Aproved', 'Declined');
CREATE TYPE reservation_request_status AS ENUM ('Open', 'Aproved', 'Declined');

-- ---------------------------------------------------------------------
-- Users
-- "user" is a reserved word, hence app_user. The subtypes have no extra
-- attributes, so a role column is enough.
-- ---------------------------------------------------------------------
CREATE TABLE app_user (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name          text      NOT NULL,
    email         text      NOT NULL,
    password_hash text      NOT NULL,   -- store a hash, never the plain password
    role          user_role NOT NULL
);
CREATE UNIQUE INDEX app_user_email_uq ON app_user (lower(email));

-- ---------------------------------------------------------------------
-- Resources (one base table plus one table per subtype)
-- The composite FK guarantees a resource has at most one, matching, subtype.
-- ---------------------------------------------------------------------
CREATE TABLE resource (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    resource_type resource_type NOT NULL,
    name          text          NOT NULL,
    UNIQUE (id, resource_type)
);

CREATE TABLE room (
    resource_id       bigint PRIMARY KEY,
    resource_type     resource_type       NOT NULL DEFAULT 'Room'
                      CHECK (resource_type = 'Room'),
    permission        resource_permission NOT NULL,
    is_out_of_service boolean             NOT NULL DEFAULT false,
    FOREIGN KEY (resource_id, resource_type)
        REFERENCES resource (id, resource_type) ON DELETE CASCADE
);

CREATE TABLE internal_resource (
    resource_id   bigint PRIMARY KEY,
    resource_type resource_type NOT NULL DEFAULT 'InternalResource'
                  CHECK (resource_type = 'InternalResource'),
    room_id       bigint        NOT NULL REFERENCES room (resource_id) ON DELETE RESTRICT,
    FOREIGN KEY (resource_id, resource_type)
        REFERENCES resource (id, resource_type) ON DELETE CASCADE
);
CREATE INDEX internal_resource_room_idx ON internal_resource (room_id);

CREATE TABLE external_resource (
    resource_id          bigint PRIMARY KEY,
    resource_type        resource_type       NOT NULL DEFAULT 'ExternalResource'
                         CHECK (resource_type = 'ExternalResource'),
    permission           resource_permission NOT NULL,
    unit_count           integer             NOT NULL CHECK (unit_count >= 0),
    out_of_service_count integer             NOT NULL DEFAULT 0,
    CHECK (out_of_service_count BETWEEN 0 AND unit_count),
    FOREIGN KEY (resource_id, resource_type)
        REFERENCES resource (id, resource_type) ON DELETE CASCADE
);

-- Units of an external resource that are currently placed in a room.
CREATE TABLE external_resource_room (
    external_resource_id bigint  NOT NULL
                         REFERENCES external_resource (resource_id) ON DELETE CASCADE,
    room_id              bigint  NOT NULL
                         REFERENCES room (resource_id) ON DELETE CASCADE,
    unit_count           integer NOT NULL CHECK (unit_count > 0),
    out_of_service_count integer NOT NULL DEFAULT 0,
    CHECK (out_of_service_count BETWEEN 0 AND unit_count),
    PRIMARY KEY (external_resource_id, room_id)
);
CREATE INDEX external_resource_room_room_idx ON external_resource_room (room_id);

-- ---------------------------------------------------------------------
-- Permission matrix. A missing (permission, role) pair means no access.
-- ---------------------------------------------------------------------
CREATE TABLE permission_matrix (
    permission resource_permission NOT NULL,
    role       user_role           NOT NULL,
    access     access_level        NOT NULL,
    PRIMARY KEY (permission, role)
);

INSERT INTO permission_matrix (permission, role, access) VALUES
    ('DirectAll',              'Secretary', 'DIRECT'),
    ('DirectAll',              'Educator',  'DIRECT'),
    ('DirectAll',              'Student',   'DIRECT'),
    ('StaffDirect_StudentReq', 'Secretary', 'DIRECT'),
    ('StaffDirect_StudentReq', 'Educator',  'DIRECT'),
    ('StaffDirect_StudentReq', 'Student',   'REQUEST'),
    ('StaffDirectOnly',        'Secretary', 'DIRECT'),
    ('StaffDirectOnly',        'Educator',  'DIRECT'),
    ('SecDirect_AllReq',       'Secretary', 'DIRECT'),
    ('SecDirect_AllReq',       'Educator',  'REQUEST'),
    ('SecDirect_AllReq',       'Student',   'REQUEST'),
    ('SecDirect_EduReq',       'Secretary', 'DIRECT'),
    ('SecDirect_EduReq',       'Educator',  'REQUEST'),
    ('SecDirectOnly',          'Secretary', 'DIRECT');

-- ---------------------------------------------------------------------
-- Scheduling
-- ---------------------------------------------------------------------
CREATE TABLE class_period (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    start_time time NOT NULL,
    end_time   time NOT NULL,
    CHECK (end_time > start_time),
    -- class periods may not overlap each other
    EXCLUDE USING gist (
        tsrange(DATE '2000-01-01' + start_time, DATE '2000-01-01' + end_time) WITH &&
    )
);

CREATE TABLE scheduled_period (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    class_period_id bigint NOT NULL REFERENCES class_period (id) ON DELETE RESTRICT,
    period_date     date   NOT NULL,
    UNIQUE (class_period_id, period_date)
);

-- ---------------------------------------------------------------------
-- Reservations
-- ---------------------------------------------------------------------
CREATE TABLE reservation_request (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    requester_id    bigint NOT NULL REFERENCES app_user (id) ON DELETE RESTRICT,
    answered_by_id  bigint REFERENCES app_user (id) ON DELETE RESTRICT,
    request_message text   NOT NULL DEFAULT '',
    answer_message  text,
    status          reservation_request_status NOT NULL DEFAULT 'Open',
    created_at      timestamptz NOT NULL DEFAULT now(),
    answered_at     timestamptz,
    UNIQUE (id, requester_id),           -- target of the composite FK below
    CHECK ((status = 'Open') = (answered_by_id IS NULL)),
    CHECK ((status = 'Open') = (answered_at IS NULL)),
    CHECK (status <> 'Open' OR answer_message IS NULL)
);
CREATE INDEX reservation_request_requester_idx ON reservation_request (requester_id);
CREATE INDEX reservation_request_answered_by_idx ON reservation_request (answered_by_id);
CREATE INDEX reservation_request_open_idx ON reservation_request (created_at)
    WHERE status = 'Open';

CREATE TABLE reservation (
    id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    resource_id            bigint  NOT NULL REFERENCES resource (id) ON DELETE RESTRICT,
    user_id                bigint  NOT NULL REFERENCES app_user (id) ON DELETE RESTRICT,
    reservation_request_id bigint,       -- NULL for direct reservations
    quantity               integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
    status                 reservation_status NOT NULL DEFAULT 'AwaitingAproval',
    created_at             timestamptz NOT NULL DEFAULT now(),
    -- a reservation inside a request must belong to the requester
    FOREIGN KEY (reservation_request_id, user_id)
        REFERENCES reservation_request (id, requester_id) ON DELETE CASCADE
);
CREATE INDEX reservation_resource_idx ON reservation (resource_id, status);
CREATE INDEX reservation_user_idx     ON reservation (user_id);
CREATE INDEX reservation_request_idx  ON reservation (reservation_request_id);

-- Reservation <-> ScheduledPeriod (many-to-many)
CREATE TABLE reservation_scheduled_period (
    reservation_id      bigint NOT NULL REFERENCES reservation (id) ON DELETE CASCADE,
    scheduled_period_id bigint NOT NULL REFERENCES scheduled_period (id) ON DELETE RESTRICT,
    PRIMARY KEY (reservation_id, scheduled_period_id)
);
CREATE INDEX reservation_scheduled_period_period_idx
    ON reservation_scheduled_period (scheduled_period_id);

-- ---------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------

-- Serialises concurrent changes that affect the same resource.
CREATE FUNCTION lock_resource(p_resource_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM 1 FROM resource WHERE id = p_resource_id FOR NO KEY UPDATE;
END $$;

-- Units that can be booked at once. NULL = not reservable on its own.
-- Units placed in rooms are not part of the loanable pool.
CREATE FUNCTION resource_capacity(p_resource_id bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN is_out_of_service THEN 0 ELSE 1 END::bigint
      FROM room
     WHERE resource_id = p_resource_id
    UNION ALL
    SELECT e.unit_count - e.out_of_service_count
           - COALESCE(SUM(a.unit_count - a.out_of_service_count), 0)
      FROM external_resource e
      LEFT JOIN external_resource_room a ON a.external_resource_id = e.resource_id
     WHERE e.resource_id = p_resource_id
     GROUP BY e.resource_id
$$;

-- NULL = the user cannot reserve or request this resource.
CREATE FUNCTION user_access(p_user_id bigint, p_resource_id bigint) RETURNS access_level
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

-- Fails if an approved reservation pushes any of its periods over capacity.
CREATE FUNCTION check_availability(p_reservation_id bigint) RETURNS void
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

-- ---------------------------------------------------------------------
-- Room allocations must fit within the external resource's totals
-- ---------------------------------------------------------------------
CREATE FUNCTION trg_check_allocation() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_id    bigint;
    v_total external_resource%ROWTYPE;
    v_units bigint;
    v_oos   bigint;
BEGIN
    IF TG_TABLE_NAME = 'external_resource' THEN
        v_id := NEW.resource_id;
    ELSE
        v_id := NEW.external_resource_id;
    END IF;

    PERFORM lock_resource(v_id);
    SELECT * INTO v_total FROM external_resource WHERE resource_id = v_id;
    SELECT COALESCE(SUM(unit_count), 0), COALESCE(SUM(out_of_service_count), 0)
      INTO v_units, v_oos
      FROM external_resource_room
     WHERE external_resource_id = v_id;

    IF v_units > v_total.unit_count
       OR v_oos > v_total.out_of_service_count
       OR v_total.out_of_service_count - v_oos > v_total.unit_count - v_units THEN
        RAISE EXCEPTION 'Room allocations of resource % do not match its totals', v_id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;

CREATE TRIGGER external_resource_room_check
    AFTER INSERT OR UPDATE ON external_resource_room
    FOR EACH ROW EXECUTE FUNCTION trg_check_allocation();

CREATE TRIGGER external_resource_check
    AFTER UPDATE ON external_resource
    FOR EACH ROW EXECUTE FUNCTION trg_check_allocation();

-- ---------------------------------------------------------------------
-- Reservation requests: created Open, answered once, by a Secretary
-- ---------------------------------------------------------------------
CREATE FUNCTION trg_request_guard() RETURNS trigger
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

CREATE TRIGGER reservation_request_guard
    BEFORE INSERT OR UPDATE ON reservation_request
    FOR EACH ROW EXECUTE FUNCTION trg_request_guard();

-- The answer is copied to every pending reservation in the request.
-- If any of them no longer fits, the whole approval is rolled back.
CREATE FUNCTION trg_request_answered() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE reservation
       SET status = NEW.status::text::reservation_status
     WHERE reservation_request_id = NEW.id
       AND status = 'AwaitingAproval';
    RETURN NULL;
END $$;

CREATE TRIGGER reservation_request_answered
    AFTER UPDATE OF status ON reservation_request
    FOR EACH ROW WHEN (NEW.status <> 'Open')
    EXECUTE FUNCTION trg_request_answered();

-- ---------------------------------------------------------------------
-- Reservations: permissions and status rules
-- ---------------------------------------------------------------------
CREATE FUNCTION trg_reservation_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_access         access_level;
    v_request_status reservation_request_status;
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

        IF v_access = 'DIRECT' THEN
            IF NEW.reservation_request_id IS NOT NULL THEN
                RAISE EXCEPTION 'Direct reservations do not belong to a request'
                    USING ERRCODE = 'check_violation';
            END IF;
            NEW.status := 'Aproved';
        ELSE
            IF NEW.reservation_request_id IS NULL THEN
                RAISE EXCEPTION 'This reservation requires a reservation request'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
            IF v_request_status <> 'Open' THEN
                RAISE EXCEPTION 'Cannot add to an answered request'
                    USING ERRCODE = 'check_violation';
            END IF;
            NEW.status := 'AwaitingAproval';
        END IF;
        RETURN NEW;
    END IF;

    -- UPDATE: only the status may change
    IF (NEW.resource_id, NEW.user_id, NEW.reservation_request_id, NEW.quantity)
       IS DISTINCT FROM
       (OLD.resource_id, OLD.user_id, OLD.reservation_request_id, OLD.quantity) THEN
        RAISE EXCEPTION 'Only the status of a reservation can be changed'
            USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF NEW.reservation_request_id IS NULL AND NEW.status = 'AwaitingAproval' THEN
            RAISE EXCEPTION 'A direct reservation cannot await approval'
                USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.reservation_request_id IS NOT NULL
           AND ((NEW.status = 'Aproved' AND v_request_status <> 'Aproved')
             OR (NEW.status = 'AwaitingAproval' AND v_request_status <> 'Open')) THEN
            RAISE EXCEPTION 'Reservation status must follow its request'
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER reservation_guard
    BEFORE INSERT OR UPDATE ON reservation
    FOR EACH ROW EXECUTE FUNCTION trg_reservation_guard();

CREATE FUNCTION trg_reservation_availability() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM check_availability(NEW.id);
    RETURN NULL;
END $$;

CREATE TRIGGER reservation_availability
    AFTER UPDATE OF status ON reservation
    FOR EACH ROW EXECUTE FUNCTION trg_reservation_availability();

-- ---------------------------------------------------------------------
-- Adding or changing the periods of a reservation
-- ---------------------------------------------------------------------
CREATE FUNCTION trg_period_guard() RETURNS trigger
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

CREATE TRIGGER reservation_period_guard
    BEFORE INSERT OR UPDATE ON reservation_scheduled_period
    FOR EACH ROW EXECUTE FUNCTION trg_period_guard();

CREATE FUNCTION trg_period_availability() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM check_availability(NEW.reservation_id);
    RETURN NULL;
END $$;

CREATE TRIGGER reservation_period_availability
    AFTER INSERT OR UPDATE ON reservation_scheduled_period
    FOR EACH ROW EXECUTE FUNCTION trg_period_availability();
