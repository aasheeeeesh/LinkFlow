# Deploying Linkflow Lab on Google Cloud

One VM (2 vCPU, 8 GB RAM, 30 GB disk) runs `docker-compose.prod.yml`: the app, and Caddy in front of it for HTTPS.
The VM needs four data files (13.8 GB): `linkflow.duckdb`, `history.duckdb`, `analysis.duckdb` and
`subgraph_top1000000.npz`. They travel through a private storage bucket because that upload can resume.

Differences from a local run:

| Setting | Why |
|---|---|
| `LINKFLOW_AGENT_PROVIDER=off` | No language model on the server; hides every link to the agent |
| `FORWARDED_ALLOW_IPS=172.28.0.0/24` | Trust Caddy's report of the visitor's address, so rate limits are per visitor |
| `LINKFLOW_LIVE_SLOTS=2` | At most two live computations at once, so visitors cannot use up the memory |
| `./data` mounted read-only | The site never writes data |

## 1. Sign in (PowerShell)

```powershell
winget install --id Google.CloudSDK --exact   # then open a new terminal
gcloud.cmd auth login
gcloud.cmd projects list
```

## 2. Create the resources

```powershell
$P = "<project id>"; $R = "asia-south1"; $Z = "asia-south1-a"; $B = "gs://$P-linkflow-data"
$SA = "linkflow-vm@$P.iam.gserviceaccount.com"
gcloud.cmd config set project $P
gcloud.cmd services enable compute.googleapis.com storage.googleapis.com iap.googleapis.com iam.googleapis.com

# Private network: web ports open to everyone, SSH only through Google's sign-in proxy (IAP)
gcloud.cmd compute networks create linkflow-net --subnet-mode=custom
gcloud.cmd compute networks subnets create linkflow-subnet --network=linkflow-net --region=$R --range=10.10.0.0/24
gcloud.cmd compute firewall-rules create linkflow-web --network=linkflow-net --allow="tcp:80,tcp:443,udp:443" --target-tags=linkflow-web
gcloud.cmd compute firewall-rules create linkflow-ssh-iap --network=linkflow-net --allow="tcp:22" --source-ranges="35.235.240.0/20"

# Private bucket; the VM's own account may read it and nothing else
gcloud.cmd iam service-accounts create linkflow-vm
gcloud.cmd storage buckets create $B --location=$R --uniform-bucket-level-access --public-access-prevention
gcloud.cmd storage buckets add-iam-policy-binding $B --member="serviceAccount:$SA" --role="roles/storage.objectViewer"

gcloud.cmd compute addresses create linkflow-ip --region=$R
gcloud.cmd compute instances create linkflow --zone=$Z --machine-type=e2-standard-2 `
  --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud `
  --boot-disk-size=30GB --boot-disk-type=pd-balanced --subnet=linkflow-subnet --address=linkflow-ip `
  --tags=linkflow-web --service-account=$SA --scopes=storage-ro `
  --metadata-from-file=startup-script=deploy/vm-startup.sh
```

## 3. Upload the code and data

Run the data upload again if it is interrupted: finished files are skipped and partial ones resume.

```powershell
git archive --format=tar.gz -o "$env:TEMP\site.tar.gz" HEAD
gcloud.cmd storage cp "$env:TEMP\site.tar.gz" $B/
gcloud.cmd storage cp --no-clobber data/linkflow.duckdb data/history.duckdb data/analysis.duckdb data/subgraph_top1000000.npz $B/data/
```

## 4. Start the site

`gcloud.cmd compute ssh linkflow --zone=asia-south1-a --tunnel-through-iap`, then on the VM:

```bash
B=gs://<project id>-linkflow-data
cd /opt/linkflow
sudo gcloud storage cp $B/site.tar.gz /tmp/ && sudo tar xzf /tmp/site.tar.gz
sudo gcloud storage cp --no-clobber "$B/data/*" data/
echo "SITE_ADDRESS=<host name>" | sudo tee .env
sudo docker compose -f docker-compose.prod.yml up -d --build
sudo docker compose -f docker-compose.prod.yml ps
```

Without a domain name, use the VM's address with dashes plus `.sslip.io` (for example `34-93-1-2.sslip.io`): that
free service points the name at the address, which is enough for an HTTPS certificate. With a real domain, add
A records for the domain and `www` pointing at the VM's address, then set both names in `.env` and run `up -d` again:

```bash
SITE_ADDRESS=linkflowlab.com
REDIRECT_FROM="www.linkflowlab.com, 34-100-130-83.sslip.io"   # optional: names that redirect to the main one
```

## Updating and stopping

- New code: repeat the `site.tar.gz` upload, unpack and `up -d --build`. The data stays.
- Pause: `gcloud.cmd compute instances stop linkflow --zone=asia-south1-a`. The disk and the reserved address
  still cost a little.
- The free trial ends 90 days after sign-up or when the credit is spent; everything stops unless the billing
  account is upgraded.
