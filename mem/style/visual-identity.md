---
name: ChatVibe Visual Identity
description: Indigo dark theme tokens, Poppins/Inter typography, 14px radius
type: design
---
ChatVibe brand. Default surface is dark indigo.

Palette (HSL via CSS vars in src/index.css):
- bg #0f172a, card #1e293b, hover #334155, border #334155
- primary #6366f1 (hover #4f46e5), accent green #22c55e, danger #ef4444, warning #f59e0b
- text #f1f5f9 / muted #94a3b8
- chat bubble sent = primary indigo, received = card slate
- online #22c55e, offline #64748b

Typography: Poppins (display/headings), Inter (body). No Space Grotesk.
Radius: 0.875rem (14px) base; buttons rounded-xl; inputs rounded-xl with cv-glass look.
Story rings use `.cv-story-ring` (indigo→green→amber conic gradient).
Animations: animate-fade-in for new content, hover:scale-[1.02] on primary buttons.
