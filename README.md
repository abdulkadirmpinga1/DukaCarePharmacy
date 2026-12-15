# DukaCare

A local pharmacy sales portal for a medicine shop in Tanzania. Prices are recorded in whole Tanzanian shillings (TZS).

## Start the portal

1. Open PowerShell in this folder.
2. Run `powershell -NoProfile -ExecutionPolicy Bypass -File .\server.ps1`.
3. Open `http://127.0.0.1:8765` in your browser.
4. On first launch, create the manager account, then create the first branch.
5. From **Branches**, the manager can create additional branch workspaces and switch between them.
6. From **Team**, register workers and choose the branch each worker is allowed to access.

The portal needs the PowerShell server; opening `index.html` directly will not enable login or data storage.

## Google Cloud production deployment

The Cloud Run configuration is in `Dockerfile` and `cloudbuild.yaml`. It runs one Cloud Run instance and stores the complete app state in a revision-checked Cloud SQL for PostgreSQL JSONB row. This is intended for a small pharmacy with low request volume; keep the single-instance and single-request concurrency settings unless the storage design is upgraded.

Before deploying:

1. Select a Google Cloud project, enable billing, and enable Cloud Build, Artifact Registry, Cloud Run, Cloud SQL Admin, and Secret Manager APIs.
2. Create a PostgreSQL Cloud SQL instance and a database named `dukacare` in the same region as Cloud Run. Create the `dukacare_app` PostgreSQL user with ownership of that database (or equivalent `CREATE` and read/write privileges). Enable automatic backups and point-in-time recovery.
3. Create a runtime service account. Grant it `Cloud SQL Client` and access to only the two secrets used below. Grant the Cloud Build service account permission to push to Artifact Registry, deploy Cloud Run, and act as the runtime service account.
4. Create two Secret Manager secrets: one containing the Cloud SQL user's password, and one containing a strong initial manager password (at least 12 characters). Do not put secret values in YAML or source files.
5. Create the Artifact Registry repository:

   ```sh
   gcloud artifacts repositories create dukacare --repository-format=docker --location=africa-south1
   ```

6. From the project folder (or its uploaded source in Cloud Shell), submit the build. Replace the project, instance, secret, and service-account placeholders:

   ```sh
   gcloud builds submit --config cloudbuild.yaml \
     --substitutions=_REGION=africa-south1,_INSTANCE_CONNECTION_NAME=PROJECT_ID:africa-south1:INSTANCE_NAME,_DB_NAME=dukacare,_DB_USER=dukacare_app,_DB_PASSWORD_SECRET=dukacare-db-password,_BOOTSTRAP_MANAGER_PASSWORD_SECRET=dukacare-manager-bootstrap-password,_RUN_SERVICE_ACCOUNT=dukacare-run@PROJECT_ID.iam.gserviceaccount.com \
     .
   ```

The build publishes the container and deploys a public HTTPS Cloud Run URL; DukaCare's own manager/worker login protects the portal. The manager account is initialized from the bootstrap password secret only when the database has no users. Cloud Run keeps one warm instance to avoid routine session loss, which has an ongoing cost. If you later use a custom domain, update `DUKACARE_PUBLIC_ORIGIN` to that exact HTTPS origin.

### Moving existing local records

The container and Cloud Build source upload intentionally exclude `data\dukacare.json`. To migrate the current local records, run `powershell -NoProfile -ExecutionPolicy Bypass -File .\Export-DukaCareToCloudSql.ps1` before the first deployment. It creates `dukacare-import.sql`; this file contains business records and password hashes, so keep it private. The import is insert-only and fails if the Cloud SQL state row already exists. Upload it to a private Cloud Storage bucket and import it into the empty database **before** deploying the app:

```sh
gcloud storage cp dukacare-import.sql gs://PRIVATE_BUCKET/dukacare-import.sql
gcloud sql import sql INSTANCE_NAME gs://PRIVATE_BUCKET/dukacare-import.sql --database=dukacare --user=dukacare_app
```

Grant the Cloud SQL service agent read access to that object if required by the import. Verify the migrated portal, then remove the SQL file from both the computer and bucket. Importing after the app has started is not supported because the running server keeps its current state in memory.

## Roles

- **Manager:** registers workers, manages branches, and manages products, expenses, team accounts, and financial reports. Choose a branch in the sidebar to switch workspaces. Products can be updated or removed from the selected branch's inventory.
- **Worker:** can make sales, check inventory, and manage customer records for the assigned branch only. Financial reports and expenses are manager-only.

Products, sales, customers, and expenses belong to a branch. Sales are priced and stock-checked by the server before checkout. Income reports show the currently selected branch; net cash movement is income minus recorded expenses and is not profit or tax advice.

## Local data and security

In local mode the server binds only to `127.0.0.1`; business records are stored in `data\dukacare.json`, and sessions end when the server stops. In Cloud Run mode, records are stored in Cloud SQL, session cookies are marked `Secure`, and TLS is terminated by Google Cloud. Back up the local data file or configure and test Cloud SQL backups before relying on the portal.

The deployment files are provided for Google Cloud but have not been run against your Google Cloud project. Review IAM, secret access, backups, costs, and sign-in policies before using real business records. This app is not a substitute for required dispensing and record-keeping processes or verified Tanzanian tax/pharmacy integrations; confirm local requirements before live business use.
