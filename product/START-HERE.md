# Ascend __VERSION__

Using the hosted edition instead of this desktop package? Open Tasks on the website for personal schedules, employer updates and assessments. No desktop worker is needed for those features.

Ascend finds software engineering jobs that suit you, fills in the application forms, waits for your approval, sends them and tracks the replies. It runs on your own computer.

**Who it is for:** software engineers living in India who want India roles or remote roles open worldwide. Its screening rules are written for that. It scans company careers pages hosted on Greenhouse, Ashby and Lever.

The website has a separate account. Applications prepares up to ten saved jobs. Schedule shows approved sends and their history. Messages holds Gmail outreach and LinkedIn drafts. You send LinkedIn messages and submit outside forms yourself. Desktop automation runs independently. Avoid scheduling the same job in both places.

## Install

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and start it. You need about 6 GB of free disk space and 4 GB of free memory.
2. Unzip this folder somewhere permanent.
3. Windows: double-click `start.cmd`. macOS or Linux: run `sh start.sh`. The first start takes 10 minutes or more.
4. Your browser opens http://127.0.0.1:8085. Create a password, then follow the **Setup** tab.

Have ready: your resume as a PDF, a free [Gemini API key](https://aistudio.google.com/apikey), and, if you want replies tracked, a Gmail [app password](https://myaccount.google.com/apppasswords).

## Day to day

- **Needs you** lists the questions only you can answer, applications ready to send, forms to finish by hand, and replies waiting.
- Nothing is sent until you approve it. Read the answers before you approve: they go out under your name.
- **Auto** mode sends every ready application without asking, up to your daily limit. Leave it off until you trust the answers.
- **Pause** stops everything.
- Some forms show a captcha. Those move to **Finish by hand** with your answers ready to paste.

## Your data

Everything is in the `data` folder: your resume, answers, passwords, keys and history. Back it up by copying the folder while Ascend is stopped, and never share it. What leaves your computer:

- the application you approved, to that employer;
- job descriptions and your resume text, without your name, email, phone and links, to the AI you chose;
- first name, job title, employer and the email being answered, to the same AI, when you press **Draft a reply**.

## Common tasks

Run these in this folder:

| Task | Command |
| --- | --- |
| Stop | `docker compose down` |
| Forgot the password | `docker compose exec ascend python auth.py reset` |
| See what went wrong | `docker compose logs --tail 100` |
| Update | Stop, unzip the new version over this folder (your `data` folder stays), then start again |
| Remove everything | `docker compose down -v --rmi all`, then delete this folder |

## Please note

Ascend does not promise interviews or a job. Some employers and careers sites do not accept automated applications; you are responsible for where you apply and for every answer being true.

Support: __SUPPORT__
