import app from "./app.mjs";

const port = Number.parseInt(process.env.PORT ?? "8792", 10);

app.listen(port, "127.0.0.1", () => {
  console.log(`Schedule Fit API listening on http://127.0.0.1:${port}`);
});
