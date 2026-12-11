// Lets `node --test` import the app's own .ts modules: strips the types with the project's
// TypeScript (this box's Node has no built-in type stripping). Used by npm run test:review.
import { register } from 'node:module'

register('./ts-hooks.mjs', import.meta.url)
