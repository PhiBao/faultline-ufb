| Item | Blind | Known bug | Faultline reproduced | Clusters / attacks | Baseline (opinions) flagged | Wall | Est. cost |
|---|---|---|---|---|---|---|---|
| slugify-emoji |  | discarded emoji leaving invisible combining marks | **yes** | 1 / 24 | yes | 104.6s | $0.039 |
| slugify-options-undefined |  | options set to undefined overriding the defaults | **yes** | 1 / 24 | yes | 43.5s | $0.020 |
| slugify-backslash |  | backslash removed when it is the separator or preserved | **yes** | 1 / 24 | yes | 37.4s | $0.016 |
| slugify-preserve-translit |  | preserveCharacters throwing for some characters when transliterate | **yes** | 1 / 24 | yes | 39.8s | $0.016 |
| slugify-locale | yes | locale option dropping letters for Turkish and Azerbaijani | **yes** | 1 / 24 | yes | 53.7s | $0.028 |
| nanoid-non-integer-size |  | non-integer size in customRandom | **yes** | 2 / 24 | yes | 281.4s | $0.080 |
| nanoid-byte-request |  | size customRandom's byte request from the ID length | **yes** | 3 / 24 | yes | 158.1s | $0.031 |
| nanoid-cli-fractional |  | CLI validation of fractional and infinite ID sizes | **yes** | 1 / 24 | yes | 96.7s | $0.052 |
| nanoid-cli-alphabet | yes | cli alphabet validation | **yes** | 1 / 24 | yes | 68.7s | $0.059 |
| cookie-boolean-attrs |  | skip over of boolean attributes | **yes** | 3 / 24 | yes | 46.6s | $0.025 |
| hono-jwt-b64sig |  | throw JwtTokenInvalid when the signature is not valid base64 | **yes** | 1 / 24 | yes | 147.9s | $0.019 |
| hono-accept-neg-q |  | clamp a negative q to 0, not 1 | **yes** | 2 / 24 | yes | 144.5s | $0.016 |
| hono-accept-q-case |  | treat the q parameter name as case-insensitive | **yes** | 5 / 24 | yes | 168.3s | $0.029 |
| hono-linear-empty-seg | yes | don't match an empty path segment as a param | **yes** | 4 / 24 | yes | 147.3s | $0.016 |
| hono-aws-binary-xml |  | treat binary +xml archive media types as binary | **yes** | 1 / 24 | yes | 143.4s | $0.026 |
| nanoid-zero-size-browser |  | 0-size browser customAlphabet | **yes** | 2 / 24 | yes | 102s | $0.013 |

**Totals**: 16/16 bugs reproduced (blind: 3/3) · baseline flagged 16/16 · avg wall 111s/item · total est. cost $0.56.
