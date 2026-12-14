-- Make password_hash nullable (authentication is now handled by Cognito)
ALTER TABLE app_user ALTER COLUMN password_hash DROP NOT NULL;

-- Add cognito_sub to link each row to its Cognito identity
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS cognito_sub TEXT;
ALTER TABLE app_user ADD CONSTRAINT app_user_cognito_sub_key UNIQUE (cognito_sub);

-- Grant Administrator direct access to every resource permission
INSERT INTO permission_matrix (permission, role, access)
SELECT p.permission, 'Administrator', 'DIRECT'
FROM (
    SELECT DISTINCT permission FROM permission_matrix
) p
ON CONFLICT (permission, role) DO UPDATE SET access = 'DIRECT';
