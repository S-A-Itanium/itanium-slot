# Cognito setup

Pick one AWS region and use it everywhere.

1. Create the user pool:
   `aws cloudformation deploy --template-file infra/cognito.yaml --stack-name itanium-slot-auth --capabilities CAPABILITY_IAM`
2. Read the outputs:
   `aws cloudformation describe-stacks --stack-name itanium-slot-auth --query "Stacks[0].Outputs"`
3. Attach `BackendPolicyArn` to the Elastic Beanstalk instance role.
4. Elastic Beanstalk environment variables: `AWS_REGION`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`.
5. Amplify environment variables: `VITE_COGNITO_REGION`, `VITE_COGNITO_CLIENT_ID`.
6. CloudFront in front of the API must forward the `Authorization` header: use the
   `CachingDisabled` cache policy with the `AllViewer` origin request policy.
7. Migrate the database (`npm run db:migrate`), then, from the backend on the server:
   - existing accounts: `npm run users -- import`
   - first administrator of an empty system: `npm run users -- admin you@university.edu "Your Name"`

Both commands print temporary passwords (valid 30 days). Users choose their own at first sign-in.
For local development, put the same values in `backend/.env` and `frontend/.env`, run
`npm run build --workspace backend` before `npm run users`, and configure AWS credentials.
