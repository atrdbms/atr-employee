# Amrabad Tiger Reserve – Employee Database

**Website:** https://atrdbms.github.io/atr-employee/ (GitHub Pages, this repository)
**Data:** the "Employee data" Google Sheet, read and written through a small Google Apps Script "data service".

GitHub Pages can only host pages; it cannot write to Google Sheets. The Apps Script service does the
reading and writing, and it also summarises the M-STrIPES "Patrol details" sheet for each officer.

## What the website does
1. **Choose a category**: Regular or Outsourcing (taken from the `categries` tab).
2. **Dashboard & Reports**: summary tiles, charts (designation, range, division, place of working),
   Designation × Division and Designation × Range reports, and posts listed vs employees entered.
   Designations are always listed in cadre order, one for Regular and one for Outsourcing (`CADRE` in `index.html`); posts not named there follow A to Z.
   Click a number of employees (or a chart bar) to open exactly those employees in Employee Records; **Back to report** returns.
   The sheet keeps FDO, FRO, DyRO, FSO and FBO as short codes; the site shows them in full (`POST_NAMES`).
   **Filled & Vacant** tab (Regular): how many divisions, ranges, sections and beats are filled and vacant, division wise and range wise,
   with the list of places (Excel and print). Places come from the `categries` tab. A place is filled when its own officer has it as the
   main posting (range: FRO, section: FSO or DyRO, beat: FBO); additional incharge is shown but does not fill it.
   A range outside every division (Strike Force Range) is listed under its district office. Where a range has no sections or beats, its other officers are shown with the range.
   **Search employee details** (first page) looks through all categories by name, mobile number, ID, EPF number, post or place, and opens the
   full details with Edit and Report (`searchEmployees` and `showEmployee` in `index.html`). An officer finds only the employees of their own area.
3. **M-STrIPES link** (matched on Name + Designation, with FBO = Forest Beat Officer, FSO, FRO, DyRO):
   patrols, days, km, observations and last patrol date for each employee.
   Officers in M-STrIPES who are not in the employee database are only counted, not listed.
4. **Employee Records**: the same columns as the `employee data` tab, plus an M-STrIPES column. You can filter by
   Designation, Place of working, District, Division, Range, Section, Beat, Basecamp, Scheme and M-STrIPES link, and search.
   Scheme is not used for Regular employees, so it is shown only for the other categories.
   You can also edit, delete, export to Excel (CSV), export an M-STrIPES staff list, and print.
   Print gives all the filtered records on A4 landscape with every column inside the page. Photos and empty columns are left out,
   and a place or status that is the same for everyone is written once above the table (`printList` in `index.html`).
   Deleting has two steps: the full record is shown first, then the passcode must be typed. It is asked every time.
5. **Add Employee**: the dropdowns come from the `categries` tab. Typing a name suggests M-STrIPES officers and fills
   in the Designation and Range. A photo is saved to Google Drive, and the row is written to the sheet with the next ID No.
   **Date of joining present post** is available for every category and is saved as dd-mm-yyyy.
   **Qualification** is optional text for every category. It needs the column `Qualification` in row 1 of `employee data`; it is never in `getDirectory`.
   **Additional incharge** (Regular employees) holds the other beats or sections an officer looks after, one or more.
   A range can be given only to a Forest Range Officer or a Deputy Range Officer. A place that another officer already has as additional incharge is
   refused as a double entry, with that officer's name; a place with its own regular officer is allowed, with a warning.
   The import follows the same rules.
   **Duty status** records an officer who is on medical or maternity leave, on OD basis (working elsewhere for now), at a training, under suspension, absconding, retired from service, deceased or away for another reason (which must be typed),
   with a from date and remarks. A blank cell in the sheet means on duty. While an officer is away, another officer can be made
   additional incharge of the same beat, section or range without a warning, also when the officer who is away had it as
   additional incharge. An officer on OD basis or at a training keeps the additional incharge until it is removed with Edit, so only the main posting can be given to
   another officer. Nothing is removed automatically. On coming back to duty, a place that was given to someone else meanwhile is refused as a double entry.
   With **Retirement from Service** or **Death** the record is kept, but the post is counted as vacant and the person is left out of the staff counts, lists and reports;
   the Duty status filter and the search on the first page still show the record. The date of retirement or death cannot be later than today.
   It needs three columns in row 1 of `employee data`: `Duty status`, `Status from`, `Status remarks` (all plain text).
   It is shown only on this site, after the passcode; it is never in `getDirectory`. The import does not read it.
   Reports count each officer once, at the main posting; a separate report lists the officers with additional incharge.
   They are kept in one cell, each with its full place and separated by `;`:
   `Bollaram Beat, Chintapally (W) Section, Kollapur Range, Achampet Division; Lingal Section, Lingal Range, Achampet Division`.
   A new employee who is already saved is refused, and the matching record is shown.
   **Approval by the Admin**: anybody with the passcode can edit, but a change to Name, Designation, Place of working (with Circle, District, Division,
   Range, Section, Beat and Basecamp), Mobile No, Additional incharge or Duty status (with its date and remarks) waits until the Admin accepts it. The other columns are saved at
   once. The sheet keeps the old values meanwhile, so the app, the Live Tracker and the login see nothing of it. Waiting changes are on the first page; only the Admin
   has the **Accept** and **Reject** buttons there, and the Admin's own edits need no approval. The Admin is the person with "Admin" in the Users tab of the
   ATR-DBMS Login Log (`who_` in `Code.gs` asks the login service). Requests are kept in the tab `Pending changes`, made by the script. Adding and deleting work as before.
6. **Import / Export**: download a blank Excel format or all records, and add many employees from an .xlsx or CSV file.
   The file is checked before anything is saved. Duplicates (same Employee ID, EPF No or Mobile No, or the same name and
   designation with nothing to tell the two apart) are listed with the record they match and are not added. Rows with a
   missing or unknown post, a wrong mobile number or a wrong date are listed for correction.
   Rows are saved 50 at a time once the current `Code.gs` is deployed; with an older deployment they are saved one by one.

## One-time step: deploy the data service (about 5 minutes)
1. Sign in to Google with an account that can **edit** the Employee data sheet and **view** the M-STrIPES
   "Petrol details" sheet. Open https://script.google.com and click **New project**. Name it "ATR Employee Database".
2. Delete what is in `Code.gs` and paste in the contents of **`apps-script/Code.gs`** from the repository.
   To protect staff mobile and EPF numbers, open **Project Settings → Script properties**, add a property named
   `PASSCODE`, type the passcode as its value and save. Never write the passcode in `Code.gs`: this repository is public.
3. Click **Save**, then **Deploy → New deployment**. Click the gear icon and choose **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone** (this is needed for the GitHub page to reach it)
4. Click **Deploy**, then **Authorize access** and allow Sheets and Drive.
   Copy the **Web app URL**, which ends in `/exec`.
5. Send that URL to Claude, or put it into the site yourself: on GitHub open `index.html`, click the pencil icon,
   find `const API_URL = '';`, paste the URL between the quotes, and click **Commit changes**.
   The website goes live about a minute later.

If you change `Code.gs` later, use **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**.
This keeps the URL the same.

The approval needs one more permission: after pasting `Code.gs`, choose the function `checkLoginService` in the editor, press **Run** and allow it, before the new version is deployed.

## Notes
- `getDirectory` in `Code.gs` gives the ATR-DBMS app and the Live Tracker only name, designation, place of working, additional incharge and photo.
  It works without the passcode; every other action needs it.
- To change the passcode, change the value of `PASSCODE` in the script properties. It works at once, with no new
  deployment, and every device is asked for the new passcode.
- Every old deployment of the script must also run the current version, or be archived. Otherwise its address still
  gives the data without a passcode.
- Keep the header names in row 1 of the sheet the same. New posts added to `categries` show up in the dropdowns automatically.
- The M-STrIPES summary is cached for 6 hours. Use **Refresh data** to reload the employee data.
- Privacy: the Employee data sheet is currently shared as "Anyone with the link can **edit**". After the data service is
  deployed, you can set the sheet to **Restricted**. The website keeps working because the service runs as your account.
  With "Who has access: Anyone", anyone who has the service URL can read the data unless the `PASSCODE` property is set.
