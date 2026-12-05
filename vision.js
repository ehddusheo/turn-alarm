let worker;
let sequence = 0;
const jobs = new Map();

function modelWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./photo-model.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    const job = jobs.get(data.id);
    if (!job) return;
    if (data.status) {
      job.update(data.status);
      return;
    }
    jobs.delete(data.id);
    if (data.error) job.reject(new Error(data.error));
    else job.resolve(data.passed);
  };
  worker.onerror = () => {
    for (const job of jobs.values()) job.reject(new Error('Photo verification unavailable'));
    jobs.clear();
    worker.terminate();
    worker = undefined;
  };
  return worker;
}

export function verifyPhoto(blob, question, preset, update) {
  const id = ++sequence;
  const current = modelWorker();
  return new Promise((resolve, reject) => {
    jobs.set(id, { resolve, reject, update });
    current.postMessage({ id, blob, question, preset });
  });
}
