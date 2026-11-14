# Database diagram

`npm test` draws this from `db/migrations/`, so never edit it by hand.

```mermaid
erDiagram
  "account" {
    integer id PK
    text name
    text email UK
    text role "what the person may do: it decides which screens they can use"
  }
  "source" {
    integer id PK
    text name UK
    text homepage
    boolean may_store "false: fetch it live, never save a copy"
    text attribution "the credit line we must show, if any"
  }
```
