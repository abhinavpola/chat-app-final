import path from "node:path";
import typia from "typia";
import type { Profile } from "../apps/perf/src/entry.tsx";

const root = path.resolve(import.meta.dirname, "../apps/perf");
const native = Bun.argv.includes("--ios");
const isProfile = typia.createIs<Profile>();

async function webProfile() {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const file = new URL(req.url).pathname;
      return new Response(Bun.file(root + "/dist" + (file === "/" ? "/index.html" : file)));
    },
  });
  try {
    const errors: string[] = [];
    await using view = new Bun.WebView({
      width: 1280,
      height: 820,
      console(type, ...args) {
        if (type === "error") errors.push(args.join(" "));
      },
    });
    await view.navigate(server.url.href);
    const deadline = Date.now() + 22000;
    let peakMounted = 0;
    let draft = "";
    while (Date.now() < deadline) {
      const sample = (await view.evaluate(`({
        rows: document.querySelectorAll(".chat-md").length,
        typing: document.activeElement?.tagName === "TEXTAREA",
        value: document.querySelector("textarea")?.value,
        result: window.perfResult,
      })`)) as { rows: number; typing: boolean; value: string; result?: unknown };
      if (errors.length) throw new Error(errors.join("\n"));
      peakMounted = Math.max(peakMounted, sample.rows);
      if (sample.result) {
        await Bun.write(path.join(root, "dist/list.png"), await view.screenshot());
        const finished = await view.evaluate(`document.body.innerText.includes("End of stream.")`);
        if (
          !finished ||
          draft.length < 5 ||
          sample.value !== draft ||
          peakMounted < 2 ||
          peakMounted > 100
        ) {
          throw new Error(JSON.stringify({ draft, peakMounted, sample }));
        }
        return { result: sample.result, peakMounted };
      }
      if (sample.typing) {
        await view.type("x");
        draft += "x";
      }
      await Bun.sleep(100);
    }
    throw new Error(
      `List timed out: ${String(await view.evaluate("document.body.innerText")).slice(-350)}`,
    );
  } finally {
    void server.stop(true);
  }
}

async function iosProfile() {
  const device = process.env.SIMULATOR_UDID ?? "booted";
  const command = (...args: string[]) => {
    const proc = Bun.spawnSync(args, { cwd: root });
    if (proc.exitCode !== 0)
      throw new Error(
        proc.stdout
          .toString()
          .split("\n")
          .filter((s) => s.includes("error:"))
          .join("\n") + proc.stderr.toString().slice(-2500),
      );
    return proc.stdout.toString();
  };
  if (!Bun.argv.includes("--skip-build")) {
    if (!(await Bun.file(path.join(root, "ios/Podfile")).exists()))
      command("bun", "run", "prebuild:ios");
    if (!(await Bun.file(path.join(root, "ios/Podfile.lock")).exists())) {
      const pod = Bun.spawnSync(["pod", "install"], { cwd: path.join(root, "ios") });
      if (pod.exitCode) throw new Error(pod.stdout.toString() + pod.stderr.toString());
    }
    command(
      "xcodebuild",
      "-workspace",
      "ios/ChatPerf.xcworkspace",
      "-scheme",
      "ChatPerf",
      "-configuration",
      "Release",
      "-destination",
      "generic/platform=iOS Simulator",
      "-derivedDataPath",
      "build/ios",
      "ONLY_ACTIVE_ARCH=YES",
      `ARCHS=${process.arch === "arm64" ? "arm64" : "x86_64"}`,
      "-quiet",
    );
  }
  const app = "build/ios/Build/Products/Release-iphonesimulator/ChatPerf.app";
  const sim = (...args: string[]) => command("xcrun", "simctl", ...args);
  const deferred = Promise.withResolvers<unknown>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 41791,
    async fetch(req) {
      if (req.method !== "POST" || new URL(req.url).pathname !== "/result")
        return new Response(null, { status: 404 });
      deferred.resolve(await req.json());
      return new Response("OK");
    },
  });
  let peakRssKiB = 0;
  try {
    sim("install", device, app);
    const pid = sim("launch", "--terminate-running-process", device, "com.chatapp.perf")
      .split(":")
      .at(-1)!
      .trim();
    const timer = setTimeout(() => deferred.reject(new Error("iOS profile timed out")), 30000);
    const sampling = setInterval(() => {
      const size = Bun.spawnSync(["ps", "-o", "rss=", "-p", pid]);
      if (size.exitCode === 0) peakRssKiB = Math.max(peakRssKiB, Number(size.stdout.toString()));
    }, 200);
    try {
      const result = await deferred.promise;
      return { result, peakRssKiB };
    } finally {
      clearTimeout(timer);
      clearInterval(sampling);
      sim("io", device, "screenshot", "build/list-ios.png");
    }
  } finally {
    void server.stop(true);
  }
}

const { result, ...stats } = await (native ? iosProfile() : webProfile());
if (!isProfile(result)) throw new Error(`Invalid profile: ${JSON.stringify(result)}`);
console.log(JSON.stringify({ ...result, ...stats }));
if (
  !result.correct ||
  result.completed !== 100 ||
  result.initial < 9999 ||
  result.end < 10001 ||
  Math.abs(result.anchor - 5000) > 10 ||
  result.drift > 2 ||
  Math.abs(result.bottomGap) > 3 ||
  result.buffered > 100 ||
  !result.focused ||
  (native && (!result.hermes || !result.fabric))
) {
  throw new Error("List, stream or input invariant failed");
}
