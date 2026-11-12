# Database diagram

`npm test` draws this from `db/migrations/`, so never edit it by hand.

```mermaid
erDiagram
  "source" {
    integer id PK
    text name UK
    text homepage
    boolean may_store "false: fetch it live, never save a copy"
    text attribution "the credit line we must show, if any"
  }
```
