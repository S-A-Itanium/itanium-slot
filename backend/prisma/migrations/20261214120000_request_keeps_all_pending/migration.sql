-- A reservation request keeps every reservation it contains pending until it is answered.
--
-- Before: a booking that mixed resources reservable directly with resources that need
-- approval was split in two. The direct ones became Aproved at once and the others stayed
-- AwaitingAproval, so one booking ended up with mixed statuses.
--
-- Now:
--   1. If any resource of a booking needs approval, the whole booking goes into one request.
--      Resources the user could reserve directly are allowed inside a request: they are
--      created AwaitingAproval like the rest and follow the answer of the request.
--   2. A reservation inside a request always mirrors the status of its request
--      (Open -> AwaitingAproval, Aproved -> Aproved, Declined -> Declined). It can no longer
--      be approved or declined on its own while the request is still Open.
--   3. All reservations of one booking either belong to the same request or to none.
--
-- Existing rows are left untouched.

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
            -- Whatever the access level, everything inside a request is pending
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

    -- UPDATE: only the status may change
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
            -- A reservation inside a request mirrors its request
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

-- Checked when the transaction commits, so the items of a booking can be inserted in any order.
CREATE FUNCTION trg_booking_uniform() RETURNS trigger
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

CREATE CONSTRAINT TRIGGER reservation_booking_uniform
    AFTER INSERT ON reservation
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION trg_booking_uniform();
