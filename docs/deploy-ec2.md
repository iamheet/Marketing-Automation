# Deploying to a single EC2 box

Plain commands, no Terraform. Everything here creates real, billable AWS resources — review
before running anything, and run it yourself (or ask Claude to run a specific step) rather than
treating this as something to execute end-to-end unattended.

Account: `863956449350`, region `ap-south-1` (Mumbai) — matches the app's own `Asia/Kolkata`
scheduling.

## What this builds

One `t4g.small` EC2 instance running the whole stack via the repo's own `docker-compose.yml`:
`db` + `app` + `worker` + `caddy`, exactly as already proven locally in this session. Caddy gets
free, automatic HTTPS from Let's Encrypt for a real domain you point at the box. No ALB, no RDS,
no EFS, no EventBridge Scheduler — those were evaluated and dropped for cost and complexity (see
the cost section below).

## 0. Prerequisites

- A domain you control, with its DNS manageable (Route 53, or any registrar). You don't need to
  buy it through AWS — any ~₹800–1,200/year domain works, as long as you can add an A record.
- An AI provider key: `AI_API_KEY` for whichever of Anthropic, an OpenAI-compatible host
  (NVIDIA NIM / build.nvidia.com, OpenRouter) or Gemini you're using — see README.md's
  Architecture section for which one and why, and `.env.example` for the full `AI_*` variable
  list.
- Real values for `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ALERT_TELEGRAM_CHAT_ID`,
  `DISCORD_WEBHOOK_URL`, `DISCORD_BOT_TOKEN` (optional) — whichever channels you've actually set
  up. Leave the rest blank.

## 1. Create an S3 bucket for backups

```bash
aws s3api create-bucket \
  --bucket millet-mama-backups-863956449350 \
  --region ap-south-1 \
  --create-bucket-configuration LocationConstraint=ap-south-1

# Keep backups for 30 days, then let S3 delete them automatically.
cat > /tmp/lifecycle.json <<'EOF'
{"Rules":[{"ID":"expire-30d","Status":"Enabled","Filter":{},"Expiration":{"Days":30}}]}
EOF
aws s3api put-bucket-lifecycle-configuration \
  --bucket millet-mama-backups-863956449350 \
  --lifecycle-configuration file:///tmp/lifecycle.json

# Block all public access — this bucket holds a full database dump.
aws s3api put-public-access-block \
  --bucket millet-mama-backups-863956449350 \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
```

## 2. IAM role for the instance (so it can write backups to S3 without a long-lived key on the box)

```bash
cat > /tmp/trust-policy.json <<'EOF'
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ec2.amazonaws.com"},"Action":"sts:AssumeRole"}]}
EOF
aws iam create-role --role-name millet-mama-ec2 --assume-role-policy-document file:///tmp/trust-policy.json

cat > /tmp/s3-policy.json <<'EOF'
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":["s3:PutObject","s3:GetObject","s3:ListBucket"],"Resource":["arn:aws:s3:::millet-mama-backups-863956449350","arn:aws:s3:::millet-mama-backups-863956449350/*"]}]}
EOF
aws iam put-role-policy --role-name millet-mama-ec2 --policy-name s3-backups --policy-document file:///tmp/s3-policy.json
aws iam create-instance-profile --instance-profile-name millet-mama-ec2
aws iam add-role-to-instance-profile --instance-profile-name millet-mama-ec2 --role-name millet-mama-ec2
```

## 3. Security group

Only SSH (restricted to your own IP — replace `YOUR_IP`), HTTP and HTTPS are open. The app and
Postgres ports are never exposed; Caddy is the only way in.

```bash
VPC_ID=$(aws ec2 describe-vpcs --filters Name=is-default,Values=true --query 'Vpcs[0].VpcId' --output text)
SG_ID=$(aws ec2 create-security-group --group-name millet-mama-sg --description "Millet Mama app box" --vpc-id "$VPC_ID" --query GroupId --output text)

MY_IP=$(curl -s https://checkip.amazonaws.com)
aws ec2 authorize-security-group-ingress --group-id "$SG_ID" --protocol tcp --port 22 --cidr "${MY_IP}/32"
aws ec2 authorize-security-group-ingress --group-id "$SG_ID" --protocol tcp --port 80 --cidr 0.0.0.0/0
aws ec2 authorize-security-group-ingress --group-id "$SG_ID" --protocol tcp --port 443 --cidr 0.0.0.0/0
echo "SG_ID=$SG_ID"
```

## 4. Launch the instance

Amazon Linux 2023, ARM64 (Graviton — cheaper, and what the `t4g` family is). Swap in a key pair
you already have, or create one first with `aws ec2 create-key-pair`.

```bash
AMI_ID=$(aws ssm get-parameters --names /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64 --query 'Parameters[0].Value' --output text)

aws ec2 run-instances \
  --image-id "$AMI_ID" \
  --instance-type t4g.small \
  --key-name YOUR_KEY_PAIR_NAME \
  --security-group-ids "$SG_ID" \
  --iam-instance-profile Name=millet-mama-ec2 \
  --block-device-mappings '[{"DeviceName":"/dev/xvda","Ebs":{"VolumeSize":30,"VolumeType":"gp3"}}]' \
  --tag-specifications 'ResourceType=instance,Tags=[{Key=Name,Value=millet-mama}]' \
  --count 1

# Give it a stable public IP so DNS doesn't break on reboot.
INSTANCE_ID=$(aws ec2 describe-instances --filters Name=tag:Name,Values=millet-mama Name=instance-state-name,Values=running --query 'Reservations[0].Instances[0].InstanceId' --output text)
ALLOC_ID=$(aws ec2 allocate-address --domain vpc --query AllocationId --output text)
aws ec2 associate-address --instance-id "$INSTANCE_ID" --allocation-id "$ALLOC_ID"
aws ec2 describe-addresses --allocation-ids "$ALLOC_ID" --query 'Addresses[0].PublicIp' --output text
```

Point your domain's A record at that IP now, before step 6 — Caddy needs it resolvable to issue
the certificate.

## 5. SSH in and install Docker

```bash
ssh -i YOUR_KEY_PAIR.pem ec2-user@<the public IP>

sudo dnf install -y docker git
sudo systemctl enable --now docker
sudo usermod -aG docker ec2-user
# log out and back in for the group change to take effect

DOCKER_CONFIG=${DOCKER_CONFIG:-$HOME/.docker}
mkdir -p "$DOCKER_CONFIG/cli-plugins"
curl -SL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-aarch64 \
  -o "$DOCKER_CONFIG/cli-plugins/docker-compose"
chmod +x "$DOCKER_CONFIG/cli-plugins/docker-compose"
docker compose version

# aws CLI, for the backup/restore scripts
sudo dnf install -y aws-cli
```

## 6. Deploy the app

```bash
git clone https://github.com/iamheet/Marketing-Automation.git /opt/app
cd /opt/app
git checkout self-hosted   # or main, once this branch is merged

cat > .env <<'EOF'
POSTGRES_USER=millet_mama
POSTGRES_PASSWORD=<generate a real random password>
POSTGRES_DB=millet_mama
DATABASE_URL=postgres://millet_mama:<same password>@db:5432/millet_mama
DOMAIN=<your domain>
AI_PROVIDER=anthropic
AI_MODEL=claude-sonnet-5-5
AI_API_KEY=<your key>
# For an OpenAI-compatible host instead (NVIDIA NIM / build.nvidia.com, OpenRouter):
#   AI_PROVIDER=openai-compatible
#   AI_BASE_URL=https://integrate.api.nvidia.com/v1   (or https://openrouter.ai/api/v1)
#   AI_MODEL=<the host's model id>
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
ALERT_TELEGRAM_CHAT_ID=
DISCORD_WEBHOOK_URL=
DISCORD_BOT_TOKEN=
BACKUP_S3_BUCKET=millet-mama-backups-863956449350
EOF
chmod 600 .env   # not in git, readable only by you

docker compose up -d --build
docker compose ps          # all four should show healthy/running within a minute or two
docker compose logs app    # confirm migrations applied and the server started
```

Visit `https://<your domain>` — Caddy should have a valid certificate within seconds of the DNS
record resolving.

## 7. Daily backup to S3

```bash
crontab -e
# add this line (3am IST = 21:30 UTC the previous day):
30 21 * * * cd /opt/app && set -a && . ./.env && set +a && node scripts/db-backup-s3.mjs >> /var/log/millet-mama-backup.log 2>&1
```

### Testing the restore (do this once, right after your first real backup)

```bash
cd /opt/app
set -a && . ./.env && set +a
node scripts/db-restore-s3.mjs <the object key from the S3 console, e.g. 2026-12-21T...sql> restore_drill

docker compose exec db psql -U millet_mama -d restore_drill -c "select count(*) from posts;"
# compare against the live db's count — they should match (or be very close, if time passed)

docker compose exec db psql -U millet_mama -d postgres -c "drop database restore_drill;"
```

This exact drill was run locally in this session (minus the S3 leg, which needs the bucket from
step 1) against a real dump — row counts matched exactly. Run it for real once the bucket exists,
and periodically after, so "the backup works" is never just assumed.

## 8. Logs

Default: `docker compose logs -f app` / `worker` / `db` (Docker's own json-file driver, already
on by default — no setup needed). Good enough for a single box at this scale.

Optional upgrade later: the CloudWatch Logs agent, if you want logs to survive the instance being
replaced, or want to search/alert on them centrally. Not set up here — adds an IAM permission and
a config file for a benefit this size of deployment doesn't need yet.

## 9. Updating the app

```bash
cd /opt/app
git pull
docker compose up -d --build
```

Migrations run automatically on every `app` container start (idempotent — see
`scripts/db-migrate.mjs`).

---

## Cost estimate vs. the ₹5,000/month budget

| Item | Monthly (USD) | Monthly (₹, @~83.5) |
|---|---|---|
| EC2 `t4g.small` (2 vCPU, 2 GB, Mumbai on-demand) | $8.18 | ₹680 |
| EBS `gp3` 30 GB | $2.78 | ₹230 |
| S3 backups (tiny dataset, 30-day retention) | ~$0.10 | ~₹10 |
| Data transfer (low-traffic internal tool) | ~$0.50 | ~₹40 |
| Anthropic AI drafting (~5–6 posts/day, Claude Sonnet 5.5) | ~$1.50 | ~₹125 |
| Domain (amortized; billed annually, not by AWS) | ~$1 | ~₹85 |
| Elastic IP | $0 (free while attached to a running instance) | ₹0 |
| **Total** | **~$14.06** | **~₹1,175** |

**~77% under the ₹5,000/month budget**, with room to move to `t4g.medium` (2 GB → 4 GB RAM,
+$8.17/mo) if the box ever feels tight, and still land at only ~₹1,840/month — well under budget
either way.

For comparison, the ECS Fargate + ALB architecture originally proposed ran **~₹6,000–6,300/month**
— 20–26% *over* budget — almost entirely from the fixed cost of an Application Load Balancer
(~₹1,460/mo alone) and running app/db/worker as three separate always-on Fargate services instead
of three containers sharing one box. That's why this plan dropped it.
