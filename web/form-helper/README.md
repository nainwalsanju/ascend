# Ascend Form Helper for desktop Chrome

1. Extract the helper ZIP or download this repository and open `web/form-helper`.
2. In Chrome open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select the folder containing `manifest.json`. Pin Ascend Form Helper.
3. In the signed-in Ascend web app, open **Applications**. Prepare a saved job and expand just one outside draft. Check the answers.
4. Click the helper, select the fields to share, and choose **Open job form**. On the new tab, click the helper again and choose **Fill empty fields**.
5. Review every value and complete missing fields and attachments. Submit on the employer site. After confirmation, return to Ascend and choose **I submitted on the employer site** to update the tracker.

The helper supports standard forms on the Greenhouse embed, Lever and Ashby job hosts. It skips uncertain matches, existing answers, file uploads, personal questions flagged by Ascend, passwords, checkboxes and custom controls. Redirects and multiple application forms require manual entry. LinkedIn is excluded. Employers may read values immediately after filling.

The helper runs when you click it. It uses Chrome’s active-tab and scripting permissions on the selected tab. It keeps one selection in session memory for up to five minutes, bound to one tab and exact URL. Clear answers to discard it sooner. It requests no permanent site access, saves no credentials and never clicks Submit.
