# Trizen Main Admin Portal

The Trizen Main Admin Portal currently provides the Careers Management module for managing job applications and candidates. Other Trizen websites are not connected to this portal yet; each will need its admin API and access configuration before it can be managed here.

## Features

- **Dashboard** - Overview of application statistics
- **Applications List** - View all applications with filtering and search
- **Application Details** - View complete candidate information
- **Status Management** - Update application status (pending, reviewed, shortlisted, rejected, accepted)
- **Admin Authentication** - Secure login for admin users only

## Setup

1. Install dependencies:
```bash
npm install
```

2. Create `.env` file (optional, defaults to localhost):
```env
VITE_API_BASE_URL=http://localhost:5001
```

Manual **Send now** campaigns are stored and sent sequentially by the Careers backend. Closing the page or losing the browser connection does not stop a queued campaign. Configure send delays and bounded provider retries in the backend environment; the page polls server progress and can request a pause or resume. Confirmed successful recipients are not resent.

While a campaign is sending, **Pause campaign** asks the backend worker to finish the in-flight email request and stop before the next recipient. Resume from the Send now page or Manual Campaign History.

In **Bulk Email Upload → Send now**, select a saved template to restore its subject, message, HTML mode, and attachments. Use **View**, **Edit**, or **Delete** to manage the selected template; editing can update its subject and content. Use **Save as template** to save the current composition; starting a send also automatically saves or updates the template by subject. Template attachment files are stored by the backend in its private MinIO email-template bucket (configured with `MINIO_EMAIL_TEMPLATE_BUCKET` and existing `MINIO_*` credentials); the combined attachment data is limited to 7 MB.

3. Start development server:
```bash
npm run dev
```

4. Build for production:
```bash
npm run build
```

## Usage

1. Login with admin credentials
2. View dashboard for statistics
3. Navigate to Applications to see all submissions
4. Click on any application to view detailed candidate information
5. Update application status as needed

## Requirements

- Admin user account with `role: 'admin'` in the database
- Backend API running at configured URL
- Modern browser with JavaScript enabled
