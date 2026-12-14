-- Resources booked together share a booking_id and form one reservation.
ALTER TABLE reservation ADD COLUMN booking_id uuid NOT NULL DEFAULT gen_random_uuid();

-- Existing items of the same request were booked together.
UPDATE reservation r SET booking_id = g.booking_id
  FROM (SELECT reservation_request_id, gen_random_uuid() AS booking_id
          FROM reservation
         WHERE reservation_request_id IS NOT NULL
         GROUP BY reservation_request_id) g
 WHERE r.reservation_request_id = g.reservation_request_id;

CREATE INDEX reservation_booking_idx ON reservation (booking_id);
