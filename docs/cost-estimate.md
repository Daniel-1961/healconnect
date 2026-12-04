# Monthly cost estimate (Prompt 25)

**These are rough planning numbers, not quotes.** They assume the sizes in `infra/terraform` (ARM/Graviton everywhere),
light early traffic, and list prices. Cape Town (af-south-1) prices are usually higher than US regions. Before
committing a budget, enter the same sizes in the AWS Pricing Calculator (calculator.aws) for af-south-1.

| Item                               | Staging         | Production         | Notes                                              |
| ---------------------------------- | --------------- | ------------------ | -------------------------------------------------- |
| NAT gateway                        | 1 × ~$35–45     | 2 × ~$35–45        | Often the largest fixed cost. Plus data processed. |
| Load balancer (ALB)                | ~$20–25         | ~$25–35            |                                                    |
| ECS Fargate: API (0.5 vCPU, 1 GB)  | 1 task, ~$15–20 | 2 tasks, ~$30–40   | Autoscaling adds tasks at high CPU.                |
| ECS Fargate: worker                | 1 task, ~$15–20 | 1 task, ~$15–20    |                                                    |
| RDS PostgreSQL db.t4g.small        | ~$30–45         | ~$60–90 (Multi-AZ) | Plus storage (20 GB start) and backups.            |
| ElastiCache Redis cache.t4g.micro  | ~$12–18         | ~$12–18            |                                                    |
| WAF (edge + regional)              | ~$20–35         | ~$20–35            | Fixed per rule set, plus per million requests.     |
| S3, CloudFront, ECR                | ~$2–10          | ~$5–25             | Grows with files and traffic.                      |
| Secrets Manager, KMS               | ~$5–8           | ~$5–8              | About 12 secrets.                                  |
| CloudWatch logs and alarms, Lambda | ~$5–15          | ~$10–30            | Keep log retention short (set in Terraform).       |
| **AWS total (approx.)**            | **~$160–250**   | **~$260–420**      | Before taxes and data transfer spikes.             |

## Not included (depends on providers and use)

- **LiveKit video:** LiveKit Cloud charges by usage (participant minutes and bandwidth); check their current price
  page. Self-hosting on an EC2/Fargate instance near your users is the alternative.
- **Chapa:** transaction fees per payment (see your Chapa agreement).
- **SMS and voice:** per message and per minute from the chosen provider.
- **Sentry, email (SMTP), domain, Apple/Google developer accounts.**

## Ways to save

- **Staging on one server:** `docker-compose.staging.yml` on a single small VM (for example 2 vCPU / 4 GB) costs far
  less than the AWS staging stack. Use the full AWS stack only for production.
- Turn staging off at night (scale ECS services to 0, stop RDS).
- Use **Savings Plans / reserved instances** once usage is stable (often 20–40% less for RDS and Fargate).
- Add **VPC endpoints** for S3/ECR if NAT data charges grow.
