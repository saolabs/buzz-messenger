import { useId, useRef, useState, type FormEvent } from "react";
import { normalizeZaloPhone, type ZaloAddContactResult } from "../core/zalo.ts";
import { Frame } from "./frame.tsx";
import { useT } from "./i18n.ts";
import { ProviderIcon } from "./provider-icon.tsx";
import { PUSH_DEFAULT, Slice } from "./skin.tsx";

export function ZaloAddContact() {
  const t = useT();
  const running = useRef(false);
  const feedback = useId();
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ZaloAddContactResult>();
  const complete = result === "sent" || result === "pending" || result === "already" || result === "found";
  const showZalo = result === "review" || result === "unconfirmed" || result === "unavailable";
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (running.current || complete || showZalo) return;
    const number = normalizeZaloPhone(phone);
    if (!number) { setResult("invalid"); return; }
    running.current = true;
    setBusy(true);
    setResult(undefined);
    try { setResult(await window.ym.zaloAddContact(number)); }
    catch { setResult("unavailable"); }
    finally { running.current = false; setBusy(false); }
  };
  return (
    <Frame title={t("zalo.add.title")} icon={<ProviderIcon provider="zalo" />} menus={[]} closeOnly>
      <form className="zalo-add-contact" aria-label={t("zalo.add.title")} onSubmit={submit}
        onKeyDown={event => { if (event.key === "Escape" && !running.current) window.ym.close(); }}>
        <div className="zalo-add-field">
          <label>
            {t("zalo.add.phone")}
            <input autoFocus type="tel" inputMode="tel" autoComplete="off" maxLength={32} value={phone} disabled={busy}
              placeholder="0… / +84…" aria-invalid={result === "invalid" || undefined} aria-describedby={feedback}
              onChange={event => { setPhone(event.target.value); setResult(undefined); }} />
          </label>
        </div>
        <div className="dialog-hint" id={feedback} role="status">
          {busy ? t("zalo.add.working") : result ? t(`zalo.add.${result}`) : t("zalo.add.hint")}
        </div>
        <div className="dialog-buttons">
          {showZalo && <button type="button" className="hot" onClick={() => window.ym.showZaloAddContactWeb()}>
            <Slice src="theme/pushbuttons.png" n={6} states={PUSH_DEFAULT} m={[4, 4, 4, 11]} className="pushbutton">{t("zalo.open")}</Slice>
          </button>}
          {!complete && !showZalo && <button type="submit" className="hot" disabled={busy || !phone.trim()}>
            <Slice src="theme/pushbuttons.png" n={6} states={PUSH_DEFAULT} m={[4, 4, 4, 11]} className="pushbutton">{t("zalo.add.submit")}</Slice>
          </button>}
          <button type="button" className="hot zalo-add-close" disabled={busy} onClick={() => window.ym.close()}>
            <Slice src="theme/pushbuttons.png" n={6} states={[0, 1, 2]} m={[4, 4, 4, 11]} className="pushbutton">{t("zalo.add.close")}</Slice>
          </button>
        </div>
      </form>
    </Frame>
  );
}
