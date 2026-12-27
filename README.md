# Applydesk · Job search and application tracker

Find internships, research opportunities, and jobs on employer boards. Review matches in a Chrome extension, keep a local queue, and test the form filler with fictional details before using your own profile.

## Explore the project

| Component | Where to start |
| --- | --- |
| Extension | [Manifest](manifest.json) and [workspace](desk.html) |
| Discovery | [Search rules](search-config.json) and [matching logic](discovery.js) |
| Local demo | [Practice form](practice.html) |
| Optional private runner | [Discovery workflow](.github/workflows/discovery.yml) and [automation](automation/) |

The public source has no connected applicant profile, résumé, application ledger, or live feed. The example job titles and employer boards are starting points. Customize the filters in your own copy. Keep personal data out of Git.

## Optional private automation

Public repositories skip the discovery job. In your own **private** repository, dispatch the workflow on the default branch for a manual scan. To opt into scheduled scans, set the Actions variable `APPLYDESK_SCHEDULE_ENABLED` to `true`. Scan results and application state belong on the private `applydesk-feed` branch.

Applications are off by default. The separate `APPLYDESK_ENABLE_APPLICATIONS` switch permits real submissions only when set to `true`. Keep it off for development. Set `APPLYDESK_PAUSED` to `true` to pause applications. The runner reads its applicant profile, document parts, and optional answers from repository secrets. Review the [runner](automation/apply.mjs) and configure it only in a private copy you control.

## Install

1. Unzip the download into a folder you can keep.
2. In desktop Chrome, open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select the **Applydesk** folder containing `manifest.json`.
4. Open the extension from Chrome's extensions menu and select **Open workspace**. You can pin it for quick access.

## Try it locally

Open **Profile → Try practice form** and select **Try autofill**. It uses fictional contact details until you save a profile. The practice form includes a research-methods question so you can see how an unanswered requirement appears. Its submit button only displays a local practice result.

## Run an application batch

1. In **Profile**, save your first name, last name and email. Add any other details you want to reuse. Upload a résumé or academic CV as a PDF up to 4 MB.
2. Under **Saved answers**, copy a question from an application and enter your response. For a dropdown or radio question, use the exact option text. Add the position URL to limit the answer to that role. Position-specific answers take precedence over general answers.
3. In **Positions → Add positions**, paste the employer-hosted posting links, one per line. The queue recognizes Greenhouse links containing `/company/jobs/number` and Lever links containing `/company/posting-id`. You can copy either a Lever posting link or its application link. Tracking variations of a posting are counted once.
4. Choose **Fill for review** or **Auto-submit completed forms**, then select **Run queue**. Auto-submit asks you to confirm the batch before it starts. It considers only the positions queued at the time you start the run. Keep the workspace tab open. **Stop run** stops further submissions and allows an existing receipt check to finish.
5. Select **Open** next to a position to see its application. For a form marked **Needs review**, complete it in that tab and submit it yourself, or save the missing answers and choose **Requeue** for a fresh form. Select **Mark applied** after you see a confirmation from a manual submission.

## Research and university portals

Open the HTTPS application page, click the Applydesk toolbar icon and choose **Fill this form**. This works on recognizable single-page forms that expose standard fields for the applicant's name and email. It can fill contact information, university, degree, field of study, GitHub, portfolio, Google Scholar and ORCID when the labels match. Review and submit directly on the portal. Forms inside embedded frames, multi-page account workflows, email-only applications and many custom widgets need manual handling.

## How the queue handles incomplete forms

- Missing required answers, a visible verification challenge or an unsupported required control sends the form to **Needs review**. Work authorization and sponsorship answers must come from you. Use a position-specific answer when the answer depends on the role or country.
- A saved PDF attaches only to a recognized résumé or CV field. An employer may upload the file as soon as you select it, including during a fill-for-review run. The current saved PDF is used throughout a batch. To use a different CV, save it before the next batch.
- The extension fills empty, recognized fields. It preserves values already present and leaves checkboxes, including consent and certification, for you to review.
- **Applied** means Applydesk detected a confirmation on the employer's site or you marked the position yourself. **Check receipt** means a submit was attempted and the result needs verification. These positions are skipped in future batches until you explicitly requeue them.
- The Chrome queue keeps its own profile, PDF and answers in your Chrome profile. Removing the extension clears that local copy. The GitHub runner uses its separately configured encrypted secrets.

## Source

`form.js` matches and fills visible application forms. `core.js` recognizes posting URLs and updates the queue. `run.js` processes the selected positions and checks submission receipts. `desk.html` and `desk.js` provide the workspace. The popup enables one-click filling on other application pages.
