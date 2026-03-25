const { initDb } = require("./db");
const { createApp } = require("./app");
const port = process.env.PORT || 3000;
const app = createApp();

initDb()
  .then(() => {
    app.listen(port, () => {
      console.log(`Tutoring tracker running at http://localhost:${port}`);
    });
  })
  .catch((error) => {
    console.error("Failed to initialize database.", error);
    process.exit(1);
  });
