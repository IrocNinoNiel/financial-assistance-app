import app from "./app";

// Express 4 does not catch a failed promise in a handler. Log it: one bad request must not stop the server.
process.on('unhandledRejection', (reason) => console.error('Unhandled rejection:', reason));

const port = process.env.PORT || 8000;

app.listen(port, () => {
    console.log(`Example app listening on port ${port}`)
})
