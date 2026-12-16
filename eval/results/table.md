| Item | Blind | Known bug | Faultline reproduced | Clusters / attacks | Baseline (opinions) flagged | Wall | Est. cost |
|---|---|---|---|---|---|---|---|
| slugify-emoji |  | discarded emoji leaving invisible combining marks | **yes** | 1 / 24 | yes | 73.7s | $0.065 |
| slugify-options-undefined |  | options set to undefined overriding the defaults | **yes** | 1 / 24 | yes | 65.5s | $0.057 |
| slugify-backslash |  | backslash removed when it is the separator or preserved | **yes** | 1 / 24 | yes | 51.7s | $0.047 |
| slugify-preserve-translit |  | preserveCharacters throwing for some characters when transliterate | **yes** | 1 / 24 | yes | 65.3s | $0.023 |
| slugify-locale | yes | locale option dropping letters for Turkish and Azerbaijani | **yes** | 1 / 24 | yes | 57.4s | $0.020 |
| nanoid-non-integer-size |  | non-integer size in customRandom | **yes** | 2 / 24 | yes | 283.5s | $0.064 |
| nanoid-byte-request |  | size customRandom's byte request from the ID length | **yes** | 3 / 24 | yes | 158.7s | $0.037 |
| nanoid-cli-fractional |  | CLI validation of fractional and infinite ID sizes | no | 0 / 12 | yes | 182.4s | $0.044 |
| nanoid-cli-alphabet | yes | cli alphabet validation | no | 0 / 12 | yes | 159.9s | $0.006 |
| cookie-boolean-attrs |  | skip over of boolean attributes | **yes** | 6 / 24 | yes | 292.2s | $0.070 |
| hono-jwt-b64sig |  | throw JwtTokenInvalid when the signature is not valid base64 | **yes** | 1 / 24 | yes | 161s | $0.043 |
| hono-accept-neg-q |  | clamp a negative q to 0, not 1 | **yes** | 4 / 24 | yes | 153.5s | $0.055 |
| hono-accept-q-case |  | treat the q parameter name as case-insensitive | **yes** | 3 / 24 | yes | 159.4s | $0.045 |
| hono-linear-empty-seg | yes | don't match an empty path segment as a param | **yes** | 1 / 24 | yes | 193.2s | $0.020 |
| hono-aws-binary-xml |  | treat binary +xml archive media types as binary | **yes** | 2 / 24 | yes | 177.7s | $0.053 |
| nanoid-zero-size-browser |  | 0-size browser customAlphabet | **yes** | 2 / 24 | yes | 253.2s | $0.009 |

**Totals**: 14/16 bugs reproduced (blind: 2/3) · baseline flagged 16/16 · avg wall 156s/item · total est. cost $0.73.
