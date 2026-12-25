# Child Bank

A small pocket-money bank for your kids. You keep their money and write it down here;
the bank adds interest every month, so they can see their savings grow.

## Start

You need [Node.js](https://nodejs.org) 18 or newer. There is nothing else to install.

```bash
npm start
```

Then open http://localhost:3000. To use another port: `PORT=3001 npm start`.

## How interest works

- On the 1st of each month, each child gets interest on what they had saved at the end of the month before.
- Interest stays in the account, so it earns interest too.
- Each child has their own monthly rate. A new rate counts from the current month.
- The app does not need to be running on the 1st. Missed months are added when you next open it.
- If you add or remove an old entry, the interest is worked out again.

## Showing compound interest

"The magic of compound interest" on each child's page shows ten years of growth. Move the
slider to watch it. It compares leaving the interest in with taking it out every month.
Trying other numbers there does not change the account.

## Your data

Everything is in `data/bank.json`. Copy that file to make a backup. Git ignores it.

There is no password, and the app can only be opened on the computer it runs on.

## Tests

```bash
npm test
```
