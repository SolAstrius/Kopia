# App Privacy worksheet — iOS 1.0.0

Working answers for the final build and production service. Apple uses collection to mean data sent off the device and retained beyond what is needed to serve a request in real time. Include KOPIA and third-party partners, including features that a user may decline to enable. Review the [Apple definitions](https://developer.apple.com/app-store/app-privacy-details/) before saving or publishing.

The checked production API returned `NOT_FOUND` for the Teams endpoints on November 26, 2026. Revisit the Teams rows if that integration is enabled for the submitted app.

- **Do you or your third-party partners collect data from this app?** Yes.
- **Is data used for tracking?** No for the KOPIA flows reviewed. Verify the final dependency and production service inventory before publishing.
- **Purposes.** Select **App Functionality** where the data supports accounts, services, security or diagnostics. Select **Analytics** separately if the operator uses any of these data for aggregate performance or behavior measurement beyond fault diagnosis.

| Apple data type | Linked to identity | Evidence and scope |
| --- | --- | --- |
| Name | Yes | CampusNet and SECANDA account names and the chosen name displayed in university chat. |
| Email Address | Yes | SECANDA email and linked account details. |
| User ID | Yes | CampusNet username, KOPIA account ID, SECANDA ID and retained session or author identifiers. Guest author identifiers can link guest posts to each other. |
| Device ID | Yes | Optional push token associated with the account. Include any retained guest device identifier used to preserve Teams access. |
| Other Financial Info | Yes | Printer-wallet balance and balance-sharing records tied to SECANDA. |
| Purchase History | Yes | SECANDA and KOPIA server records retain payment attempts and outcomes, including amounts and receipts, tied to a wallet or account. |
| Other User Content | Yes | Campus event submissions and details, confession posts and votes. |
| Emails or Text Messages | Yes | University-wide chat messages with authorship. Confessions display without an author name but the service retains an author identifier. |
| Product Interaction | Yes | Redacted authenticated diagnostic breadcrumbs can include screens, actions and API requests. |
| Crash Data | Yes | Authenticated diagnostic reports can include JavaScript or render crashes. |
| Performance Data | Yes | Network timing, failure and timeout details can be included in account-linked diagnostic reports. |
| Other Diagnostic Data | Yes | Redacted diagnostic context, device/OS details and app version. |
| Other Data Types | Yes | Retained account authentication material, cached academic records such as exam-monitor data and technical request data such as IP addresses. Include retained Teams session data and homework when that integration is enabled. |

Before publishing, resolve these fields against the final API, provider contracts and retention settings:

- **Payment Info.** Check the actual stored payment instruments and card identifiers against Apple's definition. KOPIA uses a campus card identifier and SECANDA authorization. An external login flow alone does not establish that KOPIA never accesses payment information.
- Campus-card photos remain on the device in this release and calendar writes go to the device calendar. The scanner only decodes QR codes. Review all enabled production integrations and the data-handling disclosures for other supported clients before changing the shared public privacy page.
