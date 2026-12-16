// 仅将回调交给同一用户目录中正在等待登录的定制版。没有主窗口时直接退出。
import { app } from "electron";

const args = process.argv;
const callback = args.at(-1);
const url = callback && URL.canParse(callback) ? new URL(callback) : null;
if (
  args.at(-2) === "--" &&
  url?.protocol === "t3code:" &&
  url.host === "app" &&
  url.pathname === "/" &&
  !url.username &&
  !url.password
) {
  app.requestSingleInstanceLock();
}
app.quit();
