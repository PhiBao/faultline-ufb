| Item | Blind | Known bug | Faultline reproduced | Clusters / attacks | Baseline (opinions) flagged | Wall | Est. cost |
|---|---|---|---|---|---|---|---|
| slugify-emoji |  | discarded emoji leaving invisible combining marks | **yes** | 1 / 18 | yes | 78.5s | $0.056 |
| slugify-options-undefined |  | options set to undefined overriding the defaults | **yes** | 1 / 18 | yes | 72.7s | $0.026 |
| slugify-backslash |  | backslash removed when it is the separator or preserved | **yes** | 1 / 18 | yes | 67.8s | $0.051 |
| slugify-preserve-translit |  | preserveCharacters throwing for some characters when transliterate | **yes** | 1 / 18 | yes | 108.1s | $0.052 |
| slugify-locale | yes | locale option dropping letters for Turkish and Azerbaijani | **yes** | 1 / 18 | yes | 86.4s | $0.024 |
| nanoid-non-integer-size |  | non-integer size in customRandom | **yes** | 2 / 12 | yes | 149.2s | $0.052 |
| nanoid-byte-request |  | size customRandom's byte request from the ID length | **yes** | 4 / 12 | yes | 122.7s | $0.037 |
| nanoid-cli-fractional |  | CLI validation of fractional and infinite ID sizes | no | 0 / 18 | yes | 119.8s | $0.055 |
| nanoid-cli-alphabet | yes | cli alphabet validation | **yes** | 1 / 18 | yes | 261.7s | $0.050 |
| cookie-boolean-attrs |  | skip over of boolean attributes | **yes** | 6 / 18 | yes | 50.2s | $0.050 |
| hono-jwt-b64sig |  | throw JwtTokenInvalid when the signature is not valid base64 | **yes** | 2 / 18 | yes | 164.6s | $0.022 |
| hono-accept-neg-q |  | clamp a negative q to 0, not 1 | **yes** | 3 / 18 | yes | 148.7s | $0.026 |
| hono-accept-q-case |  | treat the q parameter name as case-insensitive | **yes** | 4 / 18 | yes | 143.4s | $0.020 |
| hono-linear-empty-seg | yes | don't match an empty path segment as a param | **yes** | 6 / 18 | yes | 181.9s | $0.044 |
| hono-aws-binary-xml |  | treat binary +xml archive media types as binary | **yes** | 2 / 18 | yes | 148.9s | $0.032 |
| nanoid-zero-size-browser |  | 0-size browser customAlphabet | **yes** | 2 / 18 | yes | 112.7s | $0.040 |

**Totals**: 15/16 bugs reproduced (blind: 3/3) · baseline flagged 16/16 · avg wall 126s/item · total est. cost $0.71.
