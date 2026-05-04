## Add new quick-text options for romantic relationships

Update `relationshipSmartReplies` in `src/lib/relationship-themes.ts` to extend the quick replies for `girlfriend`, `boyfriend`, `husband`, and `wife` with three new playful entries: "I hate you 😘", "I hate you too 🥰", and "I need some time to think 🙈".

### File change

**`src/lib/relationship-themes.ts`** — replace the four romantic entries in `relationshipSmartReplies`:

```ts
girlfriend: ['Miss you ❤️', 'You look beautiful!', "Can't wait to see you", 'Love you so much 😘', 'I hate you 😘', 'I hate you too 🥰', 'I need some time to think 🙈'],
boyfriend:  ['Miss you ❤️', 'Thinking of you', "Can't wait to see you", 'Love you! 😘', 'I hate you 😘', 'I hate you too 🥰', 'I need some time to think 🙈'],
husband:    ["Coming home soon?", 'Love you ❤️', "Dinner's ready!", 'Miss you darling', 'I hate you 😘', 'I hate you too 🥰', 'I need some time to think 🙈'],
wife:       ["Coming home soon?", 'Love you ❤️', 'What should we eat?', 'Miss you darling', 'I hate you 😘', 'I hate you too 🥰', 'I need some time to think 🙈'],
```

No other files require changes — quick-reply UIs read from this map directly, so the new entries appear automatically for the four relationship types.
