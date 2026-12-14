-- External resources are never related to rooms.
-- Units previously placed in rooms return to the loanable pool.
DROP TRIGGER external_resource_check ON external_resource;
DROP TABLE external_resource_room;
DROP FUNCTION trg_check_allocation();

CREATE OR REPLACE FUNCTION resource_capacity(p_resource_id bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN is_out_of_service THEN 0 ELSE 1 END::bigint
      FROM room
     WHERE resource_id = p_resource_id
    UNION ALL
    SELECT (unit_count - out_of_service_count)::bigint
      FROM external_resource
     WHERE resource_id = p_resource_id
$$;
