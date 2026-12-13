-- Allow internal resources to exist independently of rooms and be bound
-- to one or more rooms via internal_resource_room with unit/out-of-service counts.

CREATE TABLE internal_resource_room (
    internal_resource_id bigint  NOT NULL
                         REFERENCES internal_resource (resource_id) ON DELETE CASCADE,
    room_id              bigint  NOT NULL
                         REFERENCES room (resource_id) ON DELETE CASCADE,
    unit_count           integer NOT NULL CHECK (unit_count > 0),
    out_of_service_count integer NOT NULL DEFAULT 0,
    CHECK (out_of_service_count BETWEEN 0 AND unit_count),
    PRIMARY KEY (internal_resource_id, room_id)
);
CREATE INDEX internal_resource_room_room_idx ON internal_resource_room (room_id);

INSERT INTO internal_resource_room (internal_resource_id, room_id, unit_count, out_of_service_count)
SELECT resource_id, room_id, 1, 0
  FROM internal_resource
 WHERE room_id IS NOT NULL;

DROP INDEX IF EXISTS internal_resource_room_idx;
ALTER TABLE internal_resource DROP COLUMN room_id;
