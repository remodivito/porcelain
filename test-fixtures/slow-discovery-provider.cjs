process.stdin.resume();
process.stdin.on("end", () => {
  setTimeout(() => {
    process.stdout.write("[]");
  }, 250);
});
