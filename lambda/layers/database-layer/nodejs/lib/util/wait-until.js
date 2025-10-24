
class WaitUntil {
  constructor(interval, times, condition, done) {
    this._interval = interval ?? 0;
    this._times = times ?? 1;
    this._condition = condition ?? (() => true);
    this._done = done ?? (() => console.debug("Un-configured wait completed"))
  }
  interval(interval) {
    this._interval = interval;
  }
  times(times) { this._times = times; }
  condition(condition) { this._condition = condition; }
  done(done) { this._done = done; }

  runCheck(i, cond, end, prevResult) {
    if (i === this._times) {
      end(prevResult)
    } else {
      setTimeout(() => {
        process.nextTick(() => {
          const result = cond();
          if (result) {
            end(result)
          } else {
            this.runCheck(i + 1, cond, end, result);
          }
        })
      })
    }
  }
  wait() {
    this.runCheck(0, this._condition, this._done)
  }
}

async function waitUntil(interval, times, condition) {
  return await new Promise((resolve, reject) => {
    new WaitUntil(
      interval,
      times,
      condition,
        result => result ? resolve(result) : reject(result))
      .wait();
  })
}

export default waitUntil;
