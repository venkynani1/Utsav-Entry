# Run Utsav Entry on Oracle Cloud (Always Free)

Everything runs on one VM: the app, PostgreSQL (not reachable from outside), Caddy for automatic HTTPS, and a backup every 30 minutes into `deploy/oracle/backups`.

1. **Region:** sign in at cloud.oracle.com. Your home region (pick India West (Mumbai) or India South (Hyderabad)) is fixed once chosen.
2. **Create the VM:** Menu, Compute, Instances, Create instance.
   - Image: Canonical Ubuntu 24.04.
   - Shape: Ampere `VM.Standard.A1.Flex`, 2 OCPU / 12 GB (Always Free). If it says "out of capacity", use AMD `VM.Standard.E2.1.Micro` (also Always Free).
   - Networking: create a new virtual cloud network with a public subnet; keep "Assign a public IPv4 address" on.
   - SSH keys: Generate a key pair and download the private key.
3. **Open web ports:** on the instance page click the subnet, then the Default Security List, then Add Ingress Rules: Source CIDR `0.0.0.0/0`, IP protocol TCP, Destination port `80,443`.
4. **GitHub token (the repo is private):** github.com/settings/personal-access-tokens/new, Only select repositories: Utsav-Entry, Repository permissions, Contents: Read-only. Copy the token.
5. **Connect:** use Cloud Shell (the `>_` icon in the Oracle console) or your laptop: `ssh -i <downloaded-key> ubuntu@<public-ip>`.
6. **Install:**
   ```bash
   sudo apt-get update && sudo apt-get install -y git
   git clone https://github.com/venkynani1/Utsav-Entry.git     # username: venkynani1, password: the token
   cd Utsav-Entry/deploy/oracle
   sudo ./setup.sh                    # or: sudo ./setup.sh utsav.yourdomain.com
   ```
   It takes 5 to 10 minutes and prints the site address and the organizer password (also stored in `deploy/oracle/.env`).
7. **Prepare the event** at `https://<address>/admin`: upload the list, set the gate PIN, print the poster, and open check-in on event day.

Update to the latest code: `cd ~/Utsav-Entry/deploy/oracle && sudo git -C ../.. pull && sudo ./setup.sh`.
Logs: `sudo docker compose logs -f app`. Restore a backup: `sudo docker compose exec -T db pg_restore -U utsav -d utsav --clean < backups/<file>.dump`.
