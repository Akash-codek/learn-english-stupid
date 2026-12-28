# How to Deploy Cadence on Render (Step-by-Step)

You only need two free accounts: **GitHub** and **Render** (plus a free **Gemini API key** from Google AI Studio).

---

## Step 1: Get a Free Gemini API Key
1. Go to [Google AI Studio API Keys](https://aistudio.google.com/apikey).
2. Sign in with Google and click **Create API key**.
3. Copy the key and keep it safe (you will paste it in Step 4). **Do not put this key in any code file.**

---

## Step 2: Put This Project on GitHub
1. In AI Studio, click the **GitHub** button to push this app to a new GitHub repository (private or public).
2. Remember the name of the repository (for example: `cadence-english-coach`).

---

## Step 3: Deploy Automatically Using the Render Blueprint
1. Go to [dashboard.render.com](https://dashboard.render.com) and sign in (you can sign in directly with GitHub).
2. Click **New +** (top right) → **Blueprint**.
3. Select the GitHub repository you created in Step 2 and click **Connect**.
4. Render automatically reads `render.yaml` and fills in every setting for you:
   - Runtime: Node 22
   - Plan: Free
   - Build Command: `npm install --include=dev && npm run build && npm run build:server`
   - Start Command: `node server.js`
   - Health Check: `/api/health`

---

## Step 4: Add Your Gemini API Key
1. On the Render Blueprint review screen, find the **`GEMINI_API_KEY`** field.
2. Paste the API key you copied in Step 1.
3. Click **Apply** (or **Create Blueprint**).

---

## Step 5: Open Your Live App & Install on Your Phone
1. Wait about 2–4 minutes while Render builds the app until status says **Live**.
2. Click the URL at the top of the page (it looks like `https://cadence-english-coach.onrender.com`).
3. To use it like a mobile app:
   - **iPhone (Safari):** Open the link → tap **Share** → **Add to Home Screen**.
   - **Android (Chrome):** Open the link → tap the **3 dots menu** → **Install app**.

---

## Good to Know (Free Tier)
- On Render's free plan, the server sleeps after 15 minutes of inactivity. The first message after waking up takes ~30–50 seconds; after that, replies are fast.
- Your personal profile, chat history, level, and IT vocabulary stay private inside your browser (and you can export/import a backup from your Profile anytime to move between phone and laptop).
- Whenever you push updates to GitHub, Render automatically redeploys your app.
