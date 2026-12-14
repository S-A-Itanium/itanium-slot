-- Sign-in moves to AWS Cognito; accounts are linked by the Cognito "sub".
ALTER TABLE app_user ADD COLUMN cognito_sub text UNIQUE;
ALTER TABLE app_user ALTER COLUMN password_hash DROP NOT NULL;

-- Administrators may reserve every reservable resource, always directly.
CREATE OR REPLACE FUNCTION user_access(p_user_id bigint, p_resource_id bigint) RETURNS access_level
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN u.role = 'Administrator' THEN 'DIRECT'::access_level ELSE m.access END
      FROM app_user u
      JOIN (SELECT resource_id, permission FROM room
            UNION ALL
            SELECT resource_id, permission FROM external_resource) r
        ON r.resource_id = p_resource_id
      LEFT JOIN permission_matrix m
        ON m.role = u.role AND m.permission = r.permission
     WHERE u.id = p_user_id
$$;
