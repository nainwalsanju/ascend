import "server-only";
// A material profile change invalidates consent, including a replaced PDF with the same file name.
export const signature = `encode(sha256(convert_to(jsonb_build_array(p.search,p.skills,p.facts,p.resume_name,
  (select sha256(pdf) from resume_files where user_id=p.user_id))::text,'UTF8')),'hex')`;
