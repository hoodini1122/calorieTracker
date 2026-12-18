# Privacy policy: moved

The served privacy policy is `frontend/src/legal/privacy-policy.md`. It is the only copy of the text.

Why it lives there: the frontend image is built with `frontend/` as its build context, so the page's build
can only read files under `frontend/`. Keeping one copy there means the served page and the file the
digest check reads cannot diverge. The check is `frontend/src/legal/privacyPolicy.test.ts`.
