# Presenter guide: the 10-minute script

You do not need to know Db2 or Prisma. The page tells you what is happening, and each step has a line to say and a tip. This guide puts them in one place, in order.

**Before you start** (5 minutes, not part of the ten)

1. Run the [smoke check](../scripts/demo-smoke.md).
2. Open <http://127.0.0.1:8095> and connect to your Db2 once. Run all 12 steps, then press **Clean up this demo**. Now you know it works on this network.
3. Close other windows and make the browser full screen. Keep the **Under the hood** panel closed until step 8.
4. No Db2 on hand, or presenting from a link? Use Tour mode. The steps are the same, you can click any Buy button (the answers are rebuilt from the recording and labelled as simulated), and every panel says when it was recorded.

**The shape of the talk**: steps 1 and 2 say why it matters (2 minutes). Steps 3 to 7 build the app (4 minutes). Steps 8 to 10 show it working and changing (3 minutes). Steps 11 and 12 close (1 minute).

**Rules**: say the line, press the button, stop talking while it runs. If someone asks about Oracle, say only that Prisma does not list it today.

## 1. Why it matters (about 1 min)

**Headline:** Millions of developers use Prisma. Now they can choose Db2.

**Click:** Nothing to run. Read the headline, then click **Next step**.

**Say:** "Millions of developers use Prisma every week. Until now they could not pick Db2. Today they can, and I will show you a real bookshop running on it."

**Tip:** Say the numbers slowly, then stop. If asked about Oracle, say only that Prisma does not list it today. Do not say more than that.

**In Tour mode:** These numbers were checked on 17 December 2026. Sources are linked at the bottom of this page.

## 2. Connect to Db2 (about 1 min)

**Headline:** Point the demo at any Db2 12.1.

**Click:** Fill in the host, port, database, user and password (tick the "Db2 on this computer" box if Db2 runs in Podman or Docker on this laptop), then click **Connect to Db2**. Wait for the green "Db2 connected" label.

**Say:** "Any Db2 12.1 will do: in the cloud, on a server, or right here on this laptop. The demo only touches its own small bookshop area."

**Tip:** Running Db2 on this computer in Docker or Podman? Tick the box. It fills in the right address for you.

**In Tour mode:** Tour mode does not connect. It shows the Db2 server this tour was recorded on.

## 3. Install (about 0.5 min)

**Headline:** One command adds Db2 to a project.

**Click:** Click **Run the install**. Wait for **Done**, then point at the list of what arrived.

**Say:** "One command, from the same public place developers get every other library. No special build, no special tool. If you have installed any Node.js library, you have done this."

**Tip:** The install runs from a copy inside the demo, so it is quick and works without internet. Say so if someone asks.

## 4. Set up (about 0.5 min)

**Headline:** Prisma's own setup tool already knows Db2.

**Click:** Click **Run the setup**. Wait for **Done**, then point at the list of files.

**Say:** "Prisma's own setup command accepts Db2 by name. Prisma did not have to change anything. The files it wrote are the same kind every Prisma project has."

**Tip:** You do not need to explain each file. Point at the list and say these are the project's settings.

## 5. Describe the data (about 1 min)

**Headline:** Describe the business in a few lines.

**Click:** Click **Check the data model**. Point at the drawing of the tables and how they link.

**Say:** "The developer writes what the shop keeps: books, authors, customers and orders. That is the whole description. Prisma uses it to build everything else."

**Tip:** Trace one link with your finger on the drawing: a customer has orders, and an order has lines.

## 6. Create the tables (about 1 min)

**Headline:** Prisma writes Db2's own SQL for you.

**Click:** Click **Create the tables**. Scroll the SQL once, then point at the list of tables Db2 now has.

**Say:** "Nobody wrote database code here. Prisma wrote it in Db2's own dialect, showed it to us, and applied it. Now the bookshop's tables exist in Db2."

**Tip:** Scroll the SQL once. You do not need to read it. The point is that the developer did not type it.

## 7. The backend (about 1 min)

**Headline:** A complete backend fits on one screen.

**Click:** Click **Start the backend**. Scroll through the three cards: list the books, place an order, sales report.

**Say:** "This is the whole backend of the bookshop. Three short jobs: show the books, take an order, report sales. Each one is a few lines."

**Tip:** Do not read the code aloud. Read the captions. They say what each job does in plain words.

## 8. Try the shop (about 1.5 min)

**Headline:** Place an order and watch Db2 save it.

**Click:** Click **Open the shop**. In the shop on the left, click **Buy 1** on one book. Give the right side a few seconds.

**Say:** "The shop is an ordinary website. Click Buy and watch the right side: the request, the Prisma code, the SQL Db2 ran, and the saved order. This is what an app on Db2 looks like."

**Tip:** Click Buy once and give the right side a few seconds. Ask the room which of the four boxes they want to see again.

**In Tour mode:** Tour mode replays a real run. Click any Buy button: the shop and the SQL on the right are rebuilt from what was recorded, and the panel says so. Use Live mode to run it on your own Db2.

## 9. Safe by default (about 1 min)

**Headline:** Db2 never keeps half an order.

**Click:** In the shop on the left, click **Buy 3** on "The Last Copy" (only one is in stock). Point at the stock number before and after.

**Say:** "We ask for more copies than exist. The shop says no, and Db2 undoes every step of that order. Nothing is half saved, and the stock is unchanged."

**Tip:** Point at the stock number before and after. It does not move. That is the whole message.

**In Tour mode:** Tour mode replays the refused order from a real run. The order button is already set up for you.

## 10. Change the business (about 1 min)

**Headline:** The shop wants star ratings. Changes are planned first.

**Click:** Click **Add star ratings**. Wait for **Done**, then look at the stars in the shop.

**Say:** "A new idea arrives: star ratings. The developer adds one line. Prisma plans the change, shows us the SQL, and applies it safely. The stars appear in the shop."

**Tip:** Stress the order: plan first, then apply. Nothing changes in Db2 until the plan is shown.

## 11. Already run Db2? (about 0.5 min)

**Headline:** Start from the Db2 you already have.

**Click:** Click **Read the sample database**. If the page offers to load IBM's sample tables first, say yes.

**Say:** "Most companies already have Db2 data. Prisma reads that database and writes the data model for you. A team can start with what they have, not from zero."

**Tip:** If the presenter has no existing database, the page offers to load IBM's sample tables first. Say yes.

## 12. What's next (about 0.5 min)

**Headline:** Developers can now pick Db2 in Prisma.

**Click:** Nothing to run. Show the links and make the ask.

**Say:** "Developers can now pick Db2 in Prisma. Tell your customers and partners. If they build with Node.js, they can start today."

**Tip:** End with one ask: name one customer who builds with Node.js, and offer to show them this demo.

## If something goes wrong

- **Db2 will not connect.** Read the message on the page: it says what to check. A private address such as `10.88.0.6` never works from the demo; tick the "Db2 on this computer" box and use the published port.
- **A step fails.** Say "that is the real thing running, let me try again", press the button again, and read the output on the page. If it keeps failing, press **Clean up this demo**, confirm, and start from step 2. Or switch to Tour mode.
- **The page was reloaded.** Nothing is lost: it shows each step's state and output.
- **You jumped ahead.** The page offers **Prepare earlier steps**. Say yes.
- **After the talk.** Press **Clean up this demo** and confirm. It removes only what the demo made.
