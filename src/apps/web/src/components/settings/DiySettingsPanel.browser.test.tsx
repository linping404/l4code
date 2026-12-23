import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { SettingsScopeProvider } from "./SettingsScopeContext";
import { DiySettingsPanel } from "./DiySettingsPanel";

it("最近会话保留小时数可输入、重载并重置", async () => {
  const key = "t3code:recent-conversation-retention-hours";
  using stack = new DisposableStack();
  const saved = localStorage.getItem(key);
  stack.defer(() =>
    saved === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved),
  );
  localStorage.removeItem(key);
  const ui = (
    <SettingsScopeProvider search={{}} onChange={() => {}}>
      <DiySettingsPanel />
    </SettingsScopeProvider>
  );
  await using screen = await render(ui);
  const badges = screen.container.querySelectorAll('[data-slot="diy-badge"]');
  expect(badges).toHaveLength(1);
  expect(badges[0]).toHaveAttribute("aria-hidden", "false");
  const field = screen.getByLabelText("Recent thread read retention (hours)", { exact: true });
  await expect.element(field).toHaveValue("8");
  await field.fill("12");
  await userEvent.keyboard("{Enter}");
  await screen.rerender(null);
  await screen.rerender(ui);
  await expect.element(field).toHaveValue("12");
  await screen.getByRole("button", { name: "Reset recent thread read retention" }).click();
  await expect.element(field).toHaveValue("8");
});
