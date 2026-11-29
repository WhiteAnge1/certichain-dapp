"use client";

import { type SubmitEvent, useEffect, useState } from "react";
import {
  BaseError,
  ContractFunctionRevertedError,
  getAddress,
  isAddress,
  keccak256,
  stringToHex,
  zeroAddress,
} from "viem";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { useScaffoldEventHistory, useScaffoldReadContract, useScaffoldWriteContract } from "~~/hooks/scaffold-eth";
import { certiChainNetwork } from "~~/scaffold.config";

const input =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-slate-900 focus:outline-2 focus:outline-teal-700";
const button = "rounded-xl bg-teal-800 px-4 py-2.5 font-semibold text-white hover:bg-teal-900 disabled:opacity-50";
const card = "rounded-2xl border border-slate-200 bg-white p-6 shadow-sm";
const validId = /^[A-Z0-9][A-Z0-9-]{3,47}$/;
const normalize = (id: string) => id.trim().toUpperCase();
const keyFor = (id: string) => keccak256(stringToHex(id));
const date = (seconds: bigint) => new Date(Number(seconds) * 1000).toLocaleString("ru-RU");

async function hashFile(file: File) {
  if (file.size === 0 || file.size > 20 * 1024 * 1024) {
    throw new Error("Выберите непустой файл размером до 20 МБ.");
  }
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return `0x${hex}` as const;
}

const messages: Record<string, string> = {
  Unauthorized: "Эта операция доступна только издателю реестра.",
  InvalidCertificate: "Проверьте параметры сертификата.",
  DuplicateCertificate: "Этот идентификатор уже занят.",
  UnknownCertificate: "Сертификат с таким идентификатором не найден.",
  AlreadyRevoked: "Сертификат уже отозван.",
};

function describeError(error: unknown) {
  if (error instanceof BaseError) {
    const reverted = error.walk(cause => cause instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError && reverted.data?.errorName) {
      return messages[reverted.data.errorName] ?? error.shortMessage;
    }
    if (/nonce too high|nonce too low/i.test(error.message)) {
      return "MetaMask предложил неверный nonce для локальной сети. Проверьте номер операции в деталях запроса.";
    }
    return error.shortMessage;
  }
  return error instanceof Error ? error.message : "Операция завершилась ошибкой.";
}

export default function Home() {
  const { address, chainId } = useAccount();
  const wallet = useConnect();
  const { disconnect } = useDisconnect();
  const network = useSwitchChain();
  const metaMask = wallet.connectors.find(connector => connector.id === "metaMask");
  const walletError = wallet.error ?? network.error;
  const canWrite = Boolean(address && chainId === certiChainNetwork.id);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [verifyError, setVerifyError] = useState("");
  const [compareHash, setCompareHash] = useState("");
  const [compareBusy, setCompareBusy] = useState(false);
  const [mode, setMode] = useState<"issue" | "revoke">("issue");
  const [idInput, setIdInput] = useState("");
  const [recipient, setRecipient] = useState("");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File>();
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{ kind: "pending" | "success" | "error"; text: string }>();
  const key = selected ? keyFor(selected) : undefined;
  const verification = useScaffoldReadContract({
    contractName: "CertiChain",
    functionName: "verify",
    args: [key],
    query: { enabled: Boolean(key) },
  });
  const details = useScaffoldReadContract({
    contractName: "CertiChain",
    functionName: "getCertificate",
    args: [key],
    query: { enabled: Boolean(key && verification.data?.[0]) },
  });
  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "CertiChain" });

  // This small local deployment can read its complete history via RPC.
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  const issued = useScaffoldEventHistory({ contractName: "CertiChain", eventName: "CertificateIssued", watch: true });
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  const revoked = useScaffoldEventHistory({ contractName: "CertiChain", eventName: "CertificateRevoked", watch: true });
  const events = [
    ...issued.data.map(event => ({ ...event, label: "Выдан", time: event.args.issuedAt })),
    ...revoked.data.map(event => ({ ...event, label: "Отозван", time: event.args.revokedAt })),
  ].sort((a, b) =>
    a.blockNumber === b.blockNumber ? b.logIndex - a.logIndex : a.blockNumber > b.blockNumber ? -1 : 1,
  );

  useEffect(() => {
    const id = normalize(new URLSearchParams(window.location.search).get("id") ?? "");
    if (validId.test(id)) {
      setSearch(id);
      setSelected(id);
    }
  }, []);

  function verify(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = normalize(search);
    setCompareHash("");
    if (!validId.test(id)) {
      setSelected("");
      setVerifyError("Введите от 4 до 48 латинских букв, цифр или дефисов. Начните с буквы или цифры.");
      return;
    }
    setVerifyError("");
    setSelected(id);
    if (id === selected) void verification.refetch();
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWrite || submitting) return;
    const id = normalize(idInput);
    setSubmitting(true);
    try {
      if (!validId.test(id)) throw new Error("Укажите ID из 4–48 латинских букв, цифр и дефисов.");
      if (mode === "issue") {
        if (!isAddress(recipient) || getAddress(recipient) === zeroAddress)
          throw new Error("Укажите ненулевой адрес получателя.");
        const size = new TextEncoder().encode(title.trim()).length;
        if (size < 1 || size > 160) throw new Error("Название должно занимать от 1 до 160 байт UTF-8.");
        if (!file) throw new Error("Выберите файл сертификата.");
      }
      setStatus({ kind: "pending", text: "Подтвердите запрос в MetaMask и дождитесь включения в блок." });
      const options = { blockConfirmations: 1 };
      const tx =
        mode === "issue" && file
          ? await writeContractAsync(
              { functionName: "issue", args: [keyFor(id), getAddress(recipient), title.trim(), await hashFile(file)] },
              options,
            )
          : await writeContractAsync({ functionName: "revoke", args: [keyFor(id)] }, options);
      if (!tx) throw new Error("Транзакция не отправлена.");
      setStatus({
        kind: "success",
        text: `${id}: ${mode === "issue" ? "сертификат выдан" : "сертификат отозван"}. Транзакция ${tx}`,
      });
      setSearch(id);
      setSelected(id);
      setVerifyError("");
      setCompareHash("");
      if (id === selected)
        await Promise.all([verification.refetch(), ...(mode === "revoke" ? [details.refetch()] : [])]);
      await Promise.all([issued.refetch(), revoked.refetch()]);
    } catch (error) {
      setStatus({ kind: "error", text: describeError(error) });
    } finally {
      setSubmitting(false);
    }
  }

  const certificate = verification.data?.[0] ? details.data : undefined;
  return (
    <div className="min-h-screen bg-[#f3f6f4] text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-4">
          <a href="#" className="text-2xl font-black tracking-tight text-teal-950">
            CertiChain
          </a>
          <nav aria-label="Разделы" className="flex flex-wrap gap-4 text-sm font-semibold text-slate-700">
            <a href="#verify">Проверка</a>
            <a href="#manage">Управление</a>
            <a href="#history">История</a>
          </nav>
          <div className="grid justify-items-end gap-1">
            {!address ? (
              <button
                type="button"
                className={button}
                disabled={!metaMask || wallet.isPending}
                onClick={() => metaMask && wallet.connect({ connector: metaMask })}
              >
                {wallet.isPending ? "Подключение…" : "Подключить MetaMask"}
              </button>
            ) : chainId !== certiChainNetwork.id ? (
              <button
                type="button"
                className={button}
                disabled={network.isPending}
                onClick={() => network.switchChain({ chainId: certiChainNetwork.id })}
              >
                {network.isPending ? "Переключение…" : "Переключить на CertiChain Local"}
              </button>
            ) : (
              <button
                type="button"
                className="rounded-xl bg-teal-50 px-4 py-2.5 font-semibold text-teal-950"
                aria-label="Отключить MetaMask"
                title={address}
                onClick={() => disconnect()}
              >
                {address.slice(0, 6)}…{address.slice(-4)} · Отключить
              </button>
            )}
            {walletError && (
              <p role="alert" className="m-0 max-w-60 text-sm text-red-800">
                {describeError(walletError)}
              </p>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl gap-5 px-5 py-8">
        <section className="rounded-3xl bg-[#12352f] px-7 py-8 text-white sm:px-10">
          <p className="m-0 text-sm font-semibold text-teal-200">CertiChain Local · 31338</p>
          <h1 className="my-3 max-w-3xl text-4xl font-black tracking-tight sm:text-5xl">Реестр учебных сертификатов</h1>
          <p className="m-0 max-w-2xl text-teal-50">
            Проверьте статус сертификата по ID и сравните отпечаток документа, если у вас есть файл.
          </p>
        </section>
        <div className="grid items-start gap-5 md:grid-cols-2">
          <section id="verify" className={card}>
            <h2 className="mb-4 text-2xl font-bold">Проверить сертификат</h2>
            <form className="grid gap-3" onSubmit={verify}>
              <label className="grid gap-1 font-medium">
                ID сертификата
                <input
                  className={input}
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="URFU-2026-001"
                />
              </label>
              <button className={button}>Проверить</button>
            </form>
            <div aria-live="polite" className="mt-4">
              {verifyError && <p className="text-red-800">{verifyError}</p>}
              {selected && (verification.isError || (verification.data?.[0] && details.isError)) && (
                <p className="text-red-800">Ошибка чтения. Проверьте запуск Hardhat и деплой.</p>
              )}
              {selected && verification.isPending && <p>Читаем локальный реестр…</p>}
              {selected && verification.data && (
                <p data-testid="certificate-status" className="rounded-lg bg-slate-100 p-3 font-bold">
                  {selected} · {verification.data[1] ? "Действителен" : verification.data[0] ? "Отозван" : "Не найден"}
                </p>
              )}
              {certificate && (
                <div className="grid gap-2 text-sm">
                  <p className="m-0 text-lg font-bold">{certificate.title}</p>
                  <p className="m-0 break-all">Получатель · {certificate.recipient}</p>
                  <p className="m-0 break-all">Издатель · {certificate.issuer}</p>
                  <p className="m-0">Выдан · {date(certificate.issuedAt)}</p>
                  {certificate.revokedAt > 0n && <p className="m-0">Отозван · {date(certificate.revokedAt)}</p>}
                  <p className="m-0 break-all">SHA-256 · {certificate.documentHash}</p>
                  <label className="grid gap-1 font-medium">
                    Сверить файл
                    <input
                      key={selected}
                      type="file"
                      className={input}
                      disabled={compareBusy}
                      onChange={async e => {
                        const document = e.target.files?.[0];
                        setCompareHash("");
                        setVerifyError("");
                        if (!document) return;
                        setCompareBusy(true);
                        try {
                          setCompareHash(await hashFile(document));
                        } catch (error) {
                          setVerifyError(describeError(error));
                        } finally {
                          setCompareBusy(false);
                        }
                      }}
                    />
                  </label>
                  {compareHash && (
                    <p className="m-0 font-semibold">
                      {compareHash === certificate.documentHash ? "Отпечаток совпадает" : "Отпечаток отличается"}
                    </p>
                  )}
                </div>
              )}
            </div>
          </section>
          <section id="manage" className={card}>
            <h2 className="mb-4 text-2xl font-bold">Управление сертификатами</h2>
            <div className="mb-4 flex gap-2" aria-label="Операция">
              {(["issue", "revoke"] as const).map(action => (
                <button
                  key={action}
                  type="button"
                  disabled={submitting}
                  aria-pressed={mode === action}
                  onClick={() => {
                    setMode(action);
                    setStatus(undefined);
                  }}
                  className="rounded-lg border border-slate-300 px-3 py-2 font-semibold aria-pressed:bg-teal-100"
                >
                  {action === "issue" ? "Выдача" : "Отзыв"}
                </button>
              ))}
            </div>
            <form className="grid gap-3" onSubmit={submit}>
              <label className="grid gap-1 font-medium">
                ID для записи
                <input
                  required
                  className={input}
                  value={idInput}
                  onChange={e => setIdInput(e.target.value)}
                  placeholder="URFU-2026-001"
                />
              </label>
              {mode === "issue" && (
                <>
                  <label className="grid gap-1 font-medium">
                    Адрес получателя
                    <input
                      required
                      className={input}
                      value={recipient}
                      onChange={e => setRecipient(e.target.value.trim())}
                      placeholder="0x…"
                    />
                  </label>
                  <label className="grid gap-1 font-medium">
                    Название
                    <input
                      required
                      className={input}
                      value={title}
                      onChange={e => setTitle(e.target.value)}
                      placeholder="Основы технологии блокчейн"
                    />
                  </label>
                  <label className="grid gap-1 font-medium">
                    Файл сертификата
                    <input
                      required={!file}
                      type="file"
                      className={input}
                      onChange={e => setFile(e.target.files?.[0])}
                    />
                  </label>
                  {file && <p className="m-0 break-all text-sm text-slate-600">{file.name}</p>}
                </>
              )}
              {mode === "revoke" && (
                <p className="m-0 text-sm text-slate-600">Отзыв необратим. Запись останется видна в реестре.</p>
              )}
              <button className={button} disabled={!canWrite || submitting}>
                {submitting ? "Ожидаем…" : mode === "issue" ? "Выдать сертификат" : "Отозвать сертификат"}
              </button>
              {!canWrite && (
                <p className="m-0 text-sm text-slate-600">Для записи подключите MetaMask к CertiChain Local.</p>
              )}
              {status && (
                <p
                  role="status"
                  className={`m-0 break-all rounded-lg p-3 text-sm ${status.kind === "error" ? "bg-red-100 text-red-900" : status.kind === "success" ? "bg-green-100 text-green-900" : "bg-slate-100"}`}
                >
                  {status.text}
                </p>
              )}
            </form>
          </section>
        </div>
        <section id="history" className={card}>
          <h2 className="text-2xl font-bold">История событий</h2>
          {(issued.error || revoked.error) && <p className="text-red-800">Журнал временно недоступен.</p>}
          {issued.isLoading || revoked.isLoading ? (
            <p>Загрузка журнала…</p>
          ) : events.length === 0 ? (
            <p>В реестре пока нет событий.</p>
          ) : (
            <ol className="mt-3 divide-y divide-slate-200">
              {events.map(entry => (
                <li key={`${entry.transactionHash}-${entry.logIndex}`} className="py-3 text-sm">
                  <span className="font-bold">
                    {entry.label} · блок {entry.blockNumber.toString()}
                  </span>
                  {entry.time && ` · ${date(entry.time)}`}
                  <p className="my-1 break-all">Ключ ID · {entry.args.id}</p>
                  <p className="m-0 break-all">Издатель · {entry.args.issuer}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </main>
    </div>
  );
}
