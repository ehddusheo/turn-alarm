let worker;
let sequence = 0;
const jobs = new Map();

function resetWorker(current) {
  if (worker !== current) return;
  for (const job of jobs.values()) {
    clearTimeout(job.timeout);
    job.reject(new Error("Photo verification unavailable"));
  }
  jobs.clear();
  current.terminate();
  worker = undefined;
}

function modelWorker() {
  if (worker) return worker;
  const current = new Worker(
    new URL("./photo-model.js?v=1.11.0", import.meta.url),
    {
      type: "module",
    },
  );
  current.onmessage = ({ data }) => {
    const job = jobs.get(data.id);
    if (!job) return;
    if (data.status) {
      job.update?.(data.status);
      return;
    }
    jobs.delete(data.id);
    clearTimeout(job.timeout);
    if (data.error) job.reject(new Error(data.error));
    else job.resolve(data.scene ?? data.passed);
  };
  current.onerror = () => resetWorker(current);
  worker = current;
  return worker;
}

function runModel(payload, update) {
  const id = ++sequence;
  const current = modelWorker();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => resetWorker(current), 150_000);
    jobs.set(id, { resolve, reject, update, timeout });
    current.postMessage({ id, ...payload });
  });
}

export function verifyPhoto(blob, question, preset, update) {
  return runModel({ blob, question, preset }, update);
}

export function recommendScene(title) {
  return runModel({ title });
}
