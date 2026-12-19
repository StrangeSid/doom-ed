# doom-ed

**You're not doomed.**

Use it at [doomed.sidevv.xyz](https://doomed.sidevv.xyz).

Most IB revision tools either dump every past paper question on your screen at once or bury you in setup before you answer a single prompt. `doom-ed` is built for getting a little done every day so exams don't creep up on you.

![doom-ed Drill view with AI review and spaced classification](./docs/screenshot.png)

## How it works

1. **Pick your subjects and your exam scope.**
   When you make an account, choose the IBDP subjects you take, SL or HL, how many questions you want per day, and how much of the syllabus is actually on your next test. If you haven't covered Unit 4 in class yet, leave it out of scope so drills stay relevant. A collapsible desktop sidebar (full `216px` rail or compact `64px` icon-only mode) keeps navigation out of the way while you study.

2. **Do your daily drill.**
   Hit **Start Drill** on your Today page. Case studies, tables, and diagrams sit in a sticky, independently scrollable reading pane on the left while your answer editor sits on the right. Write your response in the Quill v2 rich-text editor — with bold, italic, underline, ordered/bullet lists, subscript/superscript, inline code and code blocks, plus editable tables for trace/truth-table/structured prompts — then hit **Review** for an AI check against the official IB marking scheme, or open **Show Markscheme** directly to check yourself.
   - AI Review returns estimated marks (`Est. X / Y marks`), missed markscheme points, and actionable response pointers (**Pointers to include in your response**) telling you what concepts, formulas, or command-term framing to include for full marks.
   - If the AI grades something unfairly or misses an acceptable alternative, click **Report AI mistake** right inside the review card so I can fix it.
   - Any question you've seen before automatically shuffles into a fresh variation next time so you aren't just recognizing old answers from memory.

3. **Tag what actually went wrong & review Weak Areas.**
   After checking, classify the question with one of five options — **Fully understood**, **Minor slip**, **Missed what was asked**, **Concept gap**, or **Stuck / Couldn't start** — to schedule spaced reviews. Anything tagged below **Fully understood** flows into the **Weak Areas** tab (`#weak-areas`), where extracted question prompts, IB command terms, and key markscheme previews let you launch targeted Weak Areas drills in one click. Meanwhile, your **Topics** tab colour-codes every subtopic green, teal, amber, or grey so you can see where you stand at a glance.

4. **Read the right notes when you get stuck.**
   Hit **Resources** inside a drill, Weak Areas card, or next to any topic to pull up matching IB syllabus guides, revision notes, textbooks, and examiner reports without leaving the page.

5. **Terminle (if you take Computer Science).**
   A Python output-tracing mini-game for the IBDP CS syllabus. Read the snippet and predict exact stdout or exception in 3 tries, with progressive hints if you miss.

6. **Tell me what's missing.**
   Use the **Feature Requests** tab to suggest anything you want improved or upvote requests from other students.

---

- Interested in the codebase, D1 schema, or self-hosting? See [ARCHITECTURE.md](./ARCHITECTURE.md).
- Looking for what's next (including upcoming **Subject-wise & Topic-wise Specific Drills**)? See [ROADMAP.md](./ROADMAP.md).
