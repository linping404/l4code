#define NOMINMAX
#include <windows.h>
#include <shobjidl.h>
#include <gdiplus.h>
#include <wrl/client.h>
#include <algorithm>
#include <cwchar>

namespace {
using namespace Gdiplus;
ULONG_PTR graphicsToken = 0;

HICON DrawBadge(int size, int count) {
  Bitmap bitmap(size, size, PixelFormat32bppARGB);
  Graphics graphics(&bitmap);
  graphics.SetSmoothingMode(SmoothingModeAntiAlias);
  graphics.SetPixelOffsetMode(PixelOffsetModeHalf);
  SolidBrush background(Color(255, 38, 37, 45));
  SolidBrush foreground(Color(255, 255, 255, 255));
  if (graphics.Clear(Color(0, 0, 0, 0)) != Ok ||
      graphics.FillEllipse(&background, 0, 0, size, size) != Ok) return nullptr;

  wchar_t label[4] = L"99+";
  if (count <= 99) swprintf_s(label, L"%d", count);
  FontFamily font(L"Segoe UI");
  GraphicsPath text;
  RectF bounds;
  // 用字形轮廓居中，避免数字 1 的左右留白和字体基线把小字号挤偏。
  if (text.AddString(label, -1, &font, FontStyleRegular, 100.f, PointF(0, 0),
                     StringFormat::GenericTypographic()) != Ok ||
      text.GetBounds(&bounds) != Ok || bounds.Width <= 0 || bounds.Height <= 0) return nullptr;
  const float maxHeight = count < 10 ? 0.64f : 0.54f;
  const float maxWidth = count >= 10 && count <= 99 ? 0.74f : 0.82f;
  const float scale = std::min(size * maxHeight / bounds.Height, size * maxWidth / bounds.Width);
  Matrix fit(scale, 0, 0, scale,
             size * 0.5f - scale * (bounds.X + bounds.Width / 2),
             size * 0.5f - scale * (bounds.Y + bounds.Height / 2));
  if (text.Transform(&fit) != Ok || graphics.FillPath(&foreground, &text) != Ok) return nullptr;
  HICON icon = nullptr;
  return bitmap.GetHICON(&icon) == Ok ? icon : nullptr;
}
}  // namespace

// 只在 Electron 已初始化 COM 的主线程调用。窗口句柄由桌面端取得。
extern "C" __declspec(dllexport) int SetTaskbarBadge(HWND window, int count, int size) {
  DWORD owner = 0;
  if (size < 16 || size > 64 || count <= 0 ||
      !GetWindowThreadProcessId(window, &owner) || owner != GetCurrentProcessId()) return 0;
  if (GetWindowLongPtrW(window, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) return 1;

  Microsoft::WRL::ComPtr<ITaskbarList3> taskbar;
  if (FAILED(CoCreateInstance(CLSID_TaskbarList, nullptr, CLSCTX_INPROC_SERVER,
                              IID_PPV_ARGS(&taskbar))) || FAILED(taskbar->HrInit())) return 0;
  if (!graphicsToken) {
    Gdiplus::GdiplusStartupInput input;
    ULONG_PTR token = 0;
    if (Gdiplus::GdiplusStartup(&token, &input, nullptr) != Gdiplus::Ok) return 0;
    graphicsToken = token;
  }
  HICON icon = DrawBadge(size, count);
  if (!icon) return 0;
  wchar_t description[64];
  swprintf_s(description, L"%d 个会话有新通知", count);
  const HRESULT result = taskbar->SetOverlayIcon(window, icon, description);
  DestroyIcon(icon);
  return SUCCEEDED(result);
}

extern "C" __declspec(dllexport) void CloseTaskbarBadge() {
  if (graphicsToken) Gdiplus::GdiplusShutdown(graphicsToken);
  graphicsToken = 0;
}
