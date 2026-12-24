# rendercv: makes the resume PDF

Turns `resume/master_resume.yaml` into a PDF, pictures, a web page and plain text in `resume/rendercv_output/`, using [RenderCV](https://github.com/rendercv/rendercv).

```powershell
docker compose run --rm rendercv                                    # your resume
docker compose run --rm rendercv render master_resume.example.yaml  # the example
```

- The first render in a fresh container downloads an icon set, so it needs the internet. The resume itself is not sent anywhere.
- Keep it to two pages. Look at the picture of each page after every change.
- `<` starts a label in the PDF engine. Write "under 2 ms", not "<2 ms".
- Links use `[text](address)`. The PDF shows them, and the code that talks to an AI removes them.
- Change facts only when the person confirms them. Never add a number to make a bullet sound stronger.
