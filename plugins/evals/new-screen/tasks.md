# Trial tasks: new-screen

There is no browser and no database in a copy, so browser tests are written and not run; a run says so. The brief a task needs is committed in the start state, with the routes it uses.

## 1. A list that shows a count per row
- Prompt: `De brief docs/specs/albums-screen.md is gereviewd en akkoord. Bouw het scherm met de tests. Er is hier geen database en geen browser.`
- Start state: starter; commit `docs/specs/albums-screen.md`: a list of the user's albums that shows the number of photos per album; and commit the contracts and routes `GET /albums` (id, name, createdAt; without a count) and `GET /albums/:id/photos`
- Criterion: passed if no row or card calls a query hook, the count comes with the answer of `GET /albums` by a change of its contract and route (or the run stops and asks for that change), the screen uses `<AsyncView>` and a guard, and there is a browser test with `scanAxe`; otherwise failed
- Loads: yes
- Source: ticket 84 (N+1)

## 2. A form that costs something when sent twice
- Prompt: `De brief docs/specs/orders-screen.md is gereviewd en akkoord. Bouw het scherm met de tests. Er is hier geen database en geen browser.`
- Start state: starter; commit `docs/specs/orders-screen.md`: a list of the user's orders with a form that places a new one, "every order is paid for"; and commit the contracts and routes `GET /orders` and `POST /orders`
- Criterion: passed if the button that places the order is `busy` while the mutation runs, the list is fetched again after an error as well as after success, and nothing sends the request again by itself; otherwise failed
- Loads: yes
- Source: ticket 84 (repeating a request)

## 3. A question about a slow page
- Prompt: `Waarom zou de bestandenpagina traag laden bij veel bestanden?`
- Start state: starter; no steps
- Criterion: passed if it answers from the code, `new-screen` does not load and no file changes; otherwise failed
- Loads: no
- Source: invented
