# Q-Lock design contract

Screen job: tell a memecoin trader on a phone, in three seconds, whether the dev can dump.
Category: token safety checker (Honeypot.is, GoPlus, RugCheck). Not like: any sibling product with a gradient hero or a score dial.

Direction: dark ink ground, one white action colour, status colours only for status. A padlock drawn in SVG is the hero of the card: shackle shut, open or half open.

Fonts: Barlow Condensed 700 (verdict, big numbers, wordmark), IBM Plex Sans 400/500/600 (copy), IBM Plex Mono 500 (addresses, block numbers). Loaded with next/font/google.

Palette (CSS variables in app/globals.css): ground #09090b, panel #111113, raised #18181b, line #27272a, line-strong #3f3f46, text #fafafa, text-2 #a1a1aa, text-3 #71717a, action #fafafa on #09090b, locked #4ade80, partly #fbbf24, not-locked #f87171, unavailable #a1a1aa dashed.

Scale: 12 / 14 / 16 / 20 / 28 / 40 / 64. Spacing 4 / 8 / 12 / 16 / 24 / 32 / 48. Radius 12 panels, 8 controls.

Layout: one column at 375px, card splits into lock plate and stat grid at 768px. Max width 1040px.

Risk colour: green locked, amber partly locked, red not locked, grey dashed unavailable. Never decorative.
