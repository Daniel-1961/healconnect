#!/usr/bin/env bash
# Deploy one environment (Prompt 25). Used by .github/workflows/deploy.yml; can also run by hand.
#   ENV=staging IMAGE_TAG=<git sha> ./infra/deploy.sh
# Needs: AWS credentials, docker buildx, pnpm, and these variables (from Terraform outputs / GitHub environment):
#   ECR_REPOSITORY ECS_CLUSTER PRIVATE_SUBNETS API_SECURITY_GROUP API_URL
#   WEB_BUCKET ADMIN_BUCKET WEB_DISTRIBUTION_ID ADMIN_DISTRIBUTION_ID
set -euo pipefail
: "${ENV:?}" "${IMAGE_TAG:?}" "${ECR_REPOSITORY:?}" "${ECS_CLUSTER:?}" "${PRIVATE_SUBNETS:?}" "${API_SECURITY_GROUP:?}" "${API_URL:?}"
IMAGE="$ECR_REPOSITORY:$IMAGE_TAG"
NET="awsvpcConfiguration={subnets=[$PRIVATE_SUBNETS],securityGroups=[$API_SECURITY_GROUP],assignPublicIp=DISABLED}"

echo "== 1. API image (ARM64) $IMAGE"
if ! aws ecr describe-images --repository-name "${ECR_REPOSITORY##*/}" --image-ids imageTag="$IMAGE_TAG" >/dev/null 2>&1; then
  aws ecr get-login-password | docker login --username AWS --password-stdin "${ECR_REPOSITORY%%/*}"
  docker buildx build --platform linux/arm64 -f apps/api/Dockerfile -t "$IMAGE" --push .
fi

# New task definition revision that uses this image (keeps everything else from Terraform)
register() {
  local family="hc-$ENV-$1"
  aws ecs describe-task-definition --task-definition "$family" --query taskDefinition --output json |
    jq --arg img "$IMAGE" --arg sha "$IMAGE_TAG" '.containerDefinitions[0].image = $img
      | .containerDefinitions[0].environment += [{name:"GIT_SHA",value:$sha}]
      | del(.taskDefinitionArn,.revision,.status,.requiresAttributes,.compatibilities,.registeredAt,.registeredBy)' > /tmp/td.json
  aws ecs register-task-definition --cli-input-json file:///tmp/td.json --query taskDefinition.taskDefinitionArn --output text
}

echo "== 2. Database migrations (one-off task, must succeed before the new code runs)"
MIGRATE_TD=$(register migrate)
TASK=$(aws ecs run-task --cluster "$ECS_CLUSTER" --launch-type FARGATE --task-definition "$MIGRATE_TD" --network-configuration "$NET" --query 'tasks[0].taskArn' --output text)
aws ecs wait tasks-stopped --cluster "$ECS_CLUSTER" --tasks "$TASK"
CODE=$(aws ecs describe-tasks --cluster "$ECS_CLUSTER" --tasks "$TASK" --query 'tasks[0].containers[0].exitCode' --output text)
[ "$CODE" = "0" ] || { echo "Migration failed (exit $CODE). Nothing else was changed."; exit 1; }

echo "== 3. API and worker (rolling update; ECS rolls back by itself if health checks fail)"
aws ecs update-service --cluster "$ECS_CLUSTER" --service api --task-definition "$(register api)" >/dev/null
aws ecs update-service --cluster "$ECS_CLUSTER" --service worker --task-definition "$(register worker)" >/dev/null
aws ecs wait services-stable --cluster "$ECS_CLUSTER" --services api worker

echo "== 4. Web and admin (static files to S3, then CloudFront refresh)"
for app in web admin; do
  bucket_var="$(echo "$app" | tr a-z A-Z)_BUCKET"; dist_var="$(echo "$app" | tr a-z A-Z)_DISTRIBUTION_ID"
  VITE_API_URL="$API_URL" pnpm --filter "@healconnect/$app" build
  # Hashed assets: long cache. index.html: no cache, so a release shows at once.
  aws s3 sync "apps/$app/dist/assets" "s3://${!bucket_var}/assets" --cache-control "public,max-age=31536000,immutable"
  aws s3 sync "apps/$app/dist" "s3://${!bucket_var}" --exclude "assets/*" --cache-control "no-cache" --delete
  aws cloudfront create-invalidation --distribution-id "${!dist_var}" --paths "/index.html" "/" >/dev/null
done

echo "== 5. Smoke test"
curl -fsS "$API_URL/health" | grep -q '"status":"ok"' && echo "API healthy: $ENV is on $IMAGE_TAG"
