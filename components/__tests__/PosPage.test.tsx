import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

const session = vi.hoisted(() => ({
  value: {
    data: { user: { id: "u1", name: "Lolo", role: "owner", locationId: null } },
    status: "authenticated",
  } as { data: unknown; status: string },
}));
vi.mock("next-auth/react", () => ({ useSession: () => session.value }));
vi.mock("next/link", () => ({
  default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const actions = vi.hoisted(() => ({
  lookupCodeAction: vi.fn(),
  fetchLocationsAction: vi.fn(),
  createSaleAction: vi.fn(),
}));
vi.mock("@/lib/actions", () => ({
  lookupCodeAction: actions.lookupCodeAction,
  fetchLocationsAction: actions.fetchLocationsAction,
}));
vi.mock("@/lib/sales/actions", () => ({ createSaleAction: actions.createSaleAction }));
vi.mock("@/components/inventory/Scanner", () => ({
  Scanner: () => <div data-testid="scanner" />,
}));

import POSPage from "@/app/pos/page";

const variant = (id: string, price: number) => ({
  id,
  sku: `SKU-${id}`,
  title: "M / Negro",
  size: "M",
  color: "Negro",
  price,
  barcode: null,
  inventory: [],
});
const found = (id: string, price: number, title = "Playera") => ({
  found: true as const,
  variantId: id,
  product: { id: `p-${id}`, title, category: "Ropa", brand: "Acme", imageUrl: null, variants: [variant(id, price)] },
});

const sentIds = () => actions.createSaleAction.mock.calls.map((c) => c[0].clientRequestId as string);
const cobrar = () => fireEvent.click(screen.getByRole("button", { name: /^cobrar/i }));
const reintentarCobro = () => fireEvent.click(screen.getByRole("button", { name: "Reintentar cobro" }));
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function readyWithOneLine() {
  render(<POSPage />);
  await screen.findByDisplayValue("Centro");
  await scan("111");
  await screen.findByText("Playera");
}

/** Colaborador con tienda de siempre l2 y sin tienda elegida en esta sesión. */
function asCollaborator() {
  session.value = {
    data: { user: { id: "u2", name: "Colab", role: "collaborator", locationId: "l2" } },
    status: "authenticated",
  };
  sessionStorage.removeItem("loloshop:work-location");
}

async function scan(code: string) {
  // La tienda de trabajo llega con la lista de tiendas: se escanea ya con ella elegida.
  await screen.findByText(/^Estás en:/);
  fireEvent.change(screen.getByLabelText(/código del producto/i), { target: { value: code } });
  fireEvent.click(screen.getByRole("button", { name: /usar este código/i }));
  await waitFor(() => expect(actions.lookupCodeAction).toHaveBeenCalledWith(code, expect.any(String)));
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  // Tienda elegida antes en esta sesión (sin ella el dueño tiene que elegir).
  sessionStorage.setItem("loloshop:work-location", "l1");
  session.value = {
    data: { user: { id: "u1", name: "Lolo", role: "owner", locationId: null } },
    status: "authenticated",
  };
  actions.fetchLocationsAction.mockResolvedValue([
    { id: "l1", name: "Centro" },
    { id: "l2", name: "Plaza" },
  ]);
  actions.lookupCodeAction.mockResolvedValue(found("v1", 199.95));
});

describe("POSPage", () => {
  it("sin líneas, Cobrar está deshabilitado", async () => {
    render(<POSPage />);
    await screen.findByRole("combobox", { name: /tienda/i });
    expect(screen.getByRole("button", { name: /^cobrar/i })).toBeDisabled();
  });

  it("escanear dos veces el mismo código suma cantidad y muestra el total", async () => {
    render(<POSPage />);
    await screen.findByDisplayValue("Centro");
    await scan("111");
    await screen.findByText("Playera");
    await scan("111");
    await waitFor(() => expect(screen.getByTestId("sale-total")).toHaveTextContent("$399.90"));
    expect(screen.getByRole("button", { name: /^cobrar/i })).toBeEnabled();
  });

  it("todos los roles ven el selector de tienda; el colaborador arranca en su tienda de siempre", async () => {
    const { unmount } = render(<POSPage />);
    expect(await screen.findByText("Estás en: Centro")).toBeInTheDocument();
    unmount();
    asCollaborator();
    render(<POSPage />);
    expect(await screen.findByText("Estás en: Plaza")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Cambiar tienda" })).toBeEnabled();
  });

  it("colaborador sin tienda asignada ya no queda bloqueado; con tienda guardada vende en ella", async () => {
    session.value = {
      data: { user: { id: "u3", name: "Colab", role: "collaborator", locationId: null } },
      status: "authenticated",
    };
    sessionStorage.setItem("loloshop:work-location", "l2");
    actions.createSaleAction.mockResolvedValue({ ok: true, sale: { number: 7 } });
    render(<POSPage />);
    expect(await screen.findByText("Estás en: Plaza")).toBeInTheDocument();
    expect(screen.queryByText(/no tiene una tienda asignada/i)).toBeNull();
    await scan("111");
    expect(actions.lookupCodeAction).toHaveBeenCalledWith("111", "l2");
    await screen.findByText("Playera");
    cobrar();
    await waitFor(() => expect(actions.createSaleAction).toHaveBeenCalled());
    expect(actions.createSaleAction.mock.calls[0][0].locationId).toBe("l2");
  });

  it("colaborador cambia de tienda y la venta sale con la elegida", async () => {
    asCollaborator();
    actions.createSaleAction.mockResolvedValue({ ok: true, sale: { number: 8 } });
    render(<POSPage />);
    await screen.findByText("Estás en: Plaza");
    fireEvent.change(screen.getByRole("combobox", { name: "Cambiar tienda" }), { target: { value: "l1" } });
    expect(screen.getByText("Estás en: Centro")).toBeInTheDocument();
    expect(sessionStorage.getItem("loloshop:work-location")).toBe("l1");
    await scan("111");
    await screen.findByText("Playera");
    cobrar();
    await waitFor(() => expect(actions.createSaleAction).toHaveBeenCalled());
    expect(actions.createSaleAction.mock.calls[0][0].locationId).toBe("l1");
  });

  it("el collaborator no edita el precio y vende en su tienda", async () => {
    asCollaborator();
    actions.createSaleAction.mockResolvedValue({ ok: true, sale: { number: 5 } });
    render(<POSPage />);
    await scan("111");
    await screen.findByText("Playera");
    expect(screen.queryByLabelText(/precio unitario/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^cobrar/i }));
    await waitFor(() => expect(actions.createSaleAction).toHaveBeenCalled());
    expect(actions.createSaleAction.mock.calls[0][0].locationId).toBe("l2");
  });

  it("WhatsApp con Transferencia SPAY pide el alias opcional", async () => {
    render(<POSPage />);
    await screen.findByDisplayValue("Centro");
    expect(screen.queryByLabelText(/alias del pedido/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("WhatsApp"));
    fireEvent.click(screen.getByLabelText("Transferencia SPAY"));
    expect(screen.getByLabelText(/alias del pedido/i)).toBeInTheDocument();
    expect(screen.getByText("Máximo 40 caracteres. Sin teléfono ni nombre completo.")).toBeInTheDocument();
  });

  it("tras un error de red, reintentar manda el mismo clientRequestId", async () => {
    actions.createSaleAction
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ ok: true, sale: { number: 7 } });
    render(<POSPage />);
    await screen.findByDisplayValue("Centro");
    await scan("111");
    await screen.findByText("Playera");
    const cobrar = screen.getByRole("button", { name: /^cobrar/i });
    fireEvent.click(cobrar);
    expect(cobrar).toBeDisabled();
    await screen.findByText(/no se pudo registrar/i);
    reintentarCobro();
    await screen.findByText("Venta #7 registrada");
    const [first, second] = actions.createSaleAction.mock.calls.map((c) => c[0]);
    expect(second.clientRequestId).toBe(first.clientRequestId);
    expect(first.lines).toEqual([{ variantId: "v1", quantity: 1, unitPrice: 199.95 }]);
  });

  it("NO_STOCK muestra el mensaje junto a la línea afectada", async () => {
    actions.createSaleAction.mockResolvedValue({
      ok: false,
      code: "NO_STOCK",
      message: "Solo hay 1 de esta prenda en la tienda (pediste 2).",
    });
    render(<POSPage />);
    await screen.findByDisplayValue("Centro");
    await scan("111");
    await screen.findByText("Playera");
    fireEvent.click(screen.getByRole("button", { name: /^cobrar/i }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Solo hay 1 de esta prenda en la tienda (pediste 2).");
    expect(screen.getByRole("listitem")).toContainElement(alert);
  });

  it("al tener éxito muestra el folio y vacía el carrito", async () => {
    actions.createSaleAction.mockResolvedValue({ ok: true, sale: { number: 12 } });
    render(<POSPage />);
    await screen.findByDisplayValue("Centro");
    await scan("111");
    await screen.findByText("Playera");
    fireEvent.click(screen.getByRole("button", { name: /^cobrar/i }));
    await screen.findByText("Venta #12 registrada");
    expect(screen.queryByText("Playera")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^cobrar/i })).toBeDisabled();
  });

  it("PRICE_CHANGED: actualiza el renglón, avisa y el siguiente Cobrar usa otro clientRequestId", async () => {
    asCollaborator();
    actions.createSaleAction
      .mockResolvedValueOnce({
        ok: false,
        code: "PRICE_CHANGED",
        message: "Cambió el precio de una prenda. Revisa el total y cobra de nuevo.",
        lines: [{ variantId: "v1", price: 120 }],
      })
      .mockResolvedValueOnce({ ok: true, sale: { number: 11 } });
    render(<POSPage />);
    await scan("111");
    await screen.findByText("Playera");
    cobrar();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "El precio de Playera cambió a $120. Revisa el total y cobra de nuevo.",
    );
    expect(screen.getByText("Playera")).toBeInTheDocument();
    expect(screen.getByTestId("sale-total")).toHaveTextContent("$120");
    cobrar();
    await screen.findByText("Venta #11 registrada");
    const [first, second] = sentIds();
    expect(second).not.toBe(first);
    expect(actions.createSaleAction.mock.calls[1][0].lines).toEqual([{ variantId: "v1", quantity: 1, unitPrice: 120 }]);
  });

  it("error de red y luego PRICE_CHANGED: el id no se renueva (el primer cobro pudo registrarse) y el siguiente cobro lo reutiliza", async () => {
    asCollaborator();
    actions.createSaleAction
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({
        ok: false,
        code: "PRICE_CHANGED",
        message: "Cambió el precio de una prenda. Revisa el total y cobra de nuevo.",
        lines: [{ variantId: "v1", price: 120 }],
      })
      .mockResolvedValueOnce({ ok: true, sale: { number: 12 } });
    render(<POSPage />);
    await scan("111");
    await screen.findByText("Playera");
    cobrar();
    await screen.findByText(/no se pudo registrar/i);
    reintentarCobro(); // reintento con el mismo id: el servidor solo responde PRICE_CHANGED si ese id no existe
    await screen.findByText(/El precio de Playera cambió a \$120\./);
    reintentarCobro();
    await screen.findByText("Venta #12 registrada");
    const [first, second, third] = sentIds();
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(actions.createSaleAction).toHaveBeenCalledTimes(3);
  });

  it("conflicto de identificador: el carrito queda bloqueado y solo se sale empezando otra venta", async () => {
    actions.createSaleAction.mockResolvedValueOnce({
      ok: false,
      code: "INVALID",
      reason: "request_conflict",
      message: "La venta #9 ya se registró con otros datos. Revisa el carrito y vuelve a cobrar.",
    });
    await readyWithOneLine();
    cobrar();
    await screen.findByText(/La venta #9 ya se registró con otros datos\./);
    expect(screen.getByText("Playera")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^cobrar/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reintentar cobro" })).toBeNull();
    expect(screen.getByRole("button", { name: /sumar una pieza de playera/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /quitar playera/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /ya revisé en ventas/i }));
    fireEvent.click(screen.getByRole("button", { name: /sí, empezar otra venta/i }));
    expect(screen.queryByText("Playera")).toBeNull();
    expect(screen.getByRole("button", { name: /^cobrar/i })).toBeDisabled();
  });

  it("tras un rechazo del servidor, editar el carrito cambia el id; sin cambios lo conserva", async () => {
    actions.createSaleAction.mockResolvedValue({ ok: false, code: "INVALID", message: "Algo no cuadra." });
    await readyWithOneLine();
    cobrar();
    await screen.findByText("Algo no cuadra.");
    cobrar();
    await waitFor(() => expect(actions.createSaleAction).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: /sumar una pieza de playera/i }));
    cobrar();
    await waitFor(() => expect(actions.createSaleAction).toHaveBeenCalledTimes(3));
    const [a, b, c] = sentIds();
    expect(b).toBe(a);
    expect(c).not.toBe(b);
  });

  it.each([
    ["el método de pago", () => fireEvent.click(screen.getByLabelText("Tarjeta"))],
    ["el canal", () => fireEvent.click(screen.getByLabelText("WhatsApp"))],
    ["la tienda", () => fireEvent.change(screen.getByRole("combobox", { name: /tienda/i }), { target: { value: "l2" } })],
  ])("tras un rechazo, cambiar %s cambia el id", async (_label, change) => {
    actions.createSaleAction.mockResolvedValue({ ok: false, code: "FORBIDDEN", message: "No." });
    await readyWithOneLine();
    cobrar();
    await screen.findByText("No.");
    change();
    cobrar();
    await waitFor(() => expect(actions.createSaleAction).toHaveBeenCalledTimes(2));
    const [a, b] = sentIds();
    expect(b).not.toBe(a);
  });

  it("tras un error de red, el carrito y la tienda quedan bloqueados y se reintenta lo mismo", async () => {
    actions.createSaleAction.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({ ok: true, sale: { number: 3 } });
    await readyWithOneLine();
    cobrar();
    await screen.findByText("No sabemos si la venta se registró. Reintenta el cobro o verifica en Ventas.");
    expect(screen.getByRole("button", { name: /sumar una pieza de playera/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /restar una pieza de playera/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /quitar playera/i })).toBeDisabled();
    expect(screen.getByLabelText(/precio unitario de playera/i)).toBeDisabled();
    expect(screen.getByRole("combobox", { name: /tienda/i })).toBeDisabled();
    reintentarCobro();
    await screen.findByText("Venta #3 registrada");
    const [a, b] = sentIds();
    expect(b).toBe(a);
    expect(actions.createSaleAction.mock.calls[1][0]).toEqual(actions.createSaleAction.mock.calls[0][0]);
  });

  it("incierto: 'Ya revisé en Ventas' pide confirmación, reinicia la venta y renueva el id", async () => {
    actions.createSaleAction.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({ ok: true, sale: { number: 8 } });
    await readyWithOneLine();
    cobrar();
    await screen.findByText(/no sabemos si la venta se registró/i);
    fireEvent.click(screen.getByRole("button", { name: /ya revisé en ventas: empezar otra venta/i }));
    expect(screen.getByText("Si la venta sí se registró, no la vuelvas a cobrar.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /cancelar/i }));
    expect(screen.getByText("Playera")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /ya revisé en ventas: empezar otra venta/i }));
    fireEvent.click(screen.getByRole("button", { name: /sí, empezar otra venta/i }));
    expect(screen.queryByText("Playera")).toBeNull();
    expect(screen.queryByText(/no sabemos si la venta se registró/i)).toBeNull();
    await scan("111");
    await screen.findByText("Playera");
    cobrar();
    await screen.findByText("Venta #8 registrada");
    const [a, b] = sentIds();
    expect(b).not.toBe(a);
    expect(b).toMatch(UUID_V4);
  });

  it("UNAVAILABLE (servidor lento): muestra el mensaje y reintenta con el mismo id", async () => {
    actions.createSaleAction
      .mockResolvedValueOnce({ ok: false, code: "UNAVAILABLE", message: "El servidor tardó en responder. Intenta cobrar de nuevo." })
      .mockResolvedValueOnce({ ok: true, sale: { number: 4 } });
    await readyWithOneLine();
    cobrar();
    await screen.findByText("El servidor tardó en responder. Intenta cobrar de nuevo.");
    reintentarCobro();
    await screen.findByText("Venta #4 registrada");
    const [a, b] = sentIds();
    expect(b).toBe(a);
  });

  it("error de red, luego INVALID antes del lookup, luego reintentar: conserva el mismo id", async () => {
    actions.createSaleAction
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ ok: false, code: "INVALID", message: "Mal." })
      .mockResolvedValueOnce({ ok: true, sale: { number: 5 } });
    await readyWithOneLine();
    cobrar();
    await screen.findByText(/no se pudo registrar/i);
    reintentarCobro();
    await screen.findByText("Mal.");
    reintentarCobro();
    await screen.findByText("Venta #5 registrada");
    const [a, b, c] = sentIds();
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it("UNAVAILABLE y luego rechazo: tampoco renueva el id", async () => {
    actions.createSaleAction
      .mockResolvedValueOnce({ ok: false, code: "UNAVAILABLE", message: "Lento. Intenta cobrar de nuevo." })
      .mockResolvedValueOnce({ ok: false, code: "INVALID", message: "Mal." })
      .mockResolvedValueOnce({ ok: true, sale: { number: 6 } });
    await readyWithOneLine();
    cobrar();
    await screen.findByText("Lento. Intenta cobrar de nuevo.");
    reintentarCobro();
    await screen.findByText("Mal.");
    reintentarCobro();
    await screen.findByText("Venta #6 registrada");
    const [a, b, c] = sentIds();
    expect([b, c]).toEqual([a, a]);
  });

  it("resultado undefined (el middleware redirigió): sesión vencida con enlace, no mensaje de conexión", async () => {
    actions.createSaleAction.mockResolvedValue(undefined);
    await readyWithOneLine();
    cobrar();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Tu sesión terminó. Vuelve a iniciar sesión.");
    expect(within(alert).getByRole("link", { name: /iniciar sesión/i })).toHaveAttribute("href", "/login");
    expect(screen.queryByText(/revisa tu conexión/i)).toBeNull();
  });

  it("NO_STOCK en un carrito de varias líneas: el mensaje va junto a la prenda indicada", async () => {
    actions.lookupCodeAction.mockImplementation(async (code: string) =>
      code === "222" ? found("v2", 50, "Gorra") : found("v1", 199.95),
    );
    actions.createSaleAction.mockResolvedValue({
      ok: false,
      code: "NO_STOCK",
      variantId: "v2",
      message: "Solo hay 0 de esta prenda en la tienda (pediste 1).",
    });
    await readyWithOneLine();
    await scan("222");
    await screen.findByText("Gorra");
    cobrar();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Solo hay 0 de esta prenda");
    const items = screen.getAllByRole("listitem");
    const gorra = items.find((li) => within(li).queryByText("Gorra"))!;
    const playera = items.find((li) => within(li).queryByText("Playera"))!;
    expect(gorra).toContainElement(alert);
    expect(playera).not.toContainElement(alert);
  });

  it("sesión vencida: muestra el aviso con enlace a iniciar sesión y no reintenta solo", async () => {
    actions.createSaleAction.mockResolvedValue({
      ok: false,
      code: "FORBIDDEN",
      reason: "session_expired",
      message: "Tu sesión terminó. Vuelve a iniciar sesión.",
    });
    await readyWithOneLine();
    cobrar();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Tu sesión terminó. Vuelve a iniciar sesión.");
    expect(within(alert).getByRole("link", { name: /iniciar sesión/i })).toHaveAttribute("href", "/login");
    await new Promise((r) => setTimeout(r, 50));
    expect(actions.createSaleAction).toHaveBeenCalledTimes(1);
  });

  it("lookupCodeAction devuelve undefined: sesión vencida con enlace, no mensaje de conexión", async () => {
    render(<POSPage />);
    await screen.findByDisplayValue("Centro");
    actions.lookupCodeAction.mockResolvedValue(undefined);
    fireEvent.change(screen.getByLabelText(/código del producto/i), { target: { value: "111" } });
    fireEvent.click(screen.getByRole("button", { name: /usar este código/i }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Tu sesión terminó. Vuelve a iniciar sesión.");
    expect(within(alert).getByRole("link", { name: /iniciar sesión/i })).toHaveAttribute("href", "/login");
    expect(screen.queryByText(/revisa tu conexión/i)).toBeNull();
  });

  it("Cobrar muestra el total en el botón", async () => {
    await readyWithOneLine();
    expect(screen.getByRole("button", { name: "Cobrar $199.95" })).toBeEnabled();
  });

  it("el aviso de la venta va arriba, antes del escáner", async () => {
    actions.createSaleAction.mockResolvedValue({ ok: true, sale: { number: 12, status: "paid" } });
    await readyWithOneLine();
    cobrar();
    const notice = await screen.findByText("Venta #12 registrada");
    const scanner = screen.getByTestId("scanner");
    expect(notice.compareDocumentPosition(scanner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("transferencia pendiente avisa que el pago está por confirmar", async () => {
    actions.createSaleAction.mockResolvedValue({ ok: true, sale: { number: 13, status: "pending_payment" } });
    await readyWithOneLine();
    cobrar();
    await screen.findByText("Venta #13 registrada. Pago por confirmar.");
  });

  it("fetchLocationsAction sin valor (sesión vencida): aviso con enlace y el selector no queda en Cargando", async () => {
    actions.fetchLocationsAction.mockResolvedValue(undefined);
    render(<POSPage />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Tu sesión terminó. Vuelve a iniciar sesión.");
    expect(within(alert).getByRole("link", { name: /iniciar sesión/i })).toHaveAttribute("href", "/login");
    expect(screen.queryByText("Cargando tiendas…")).toBeNull();
  });

  it("fetchLocationsAction falla: mensaje y Reintentar vuelve a cargar", async () => {
    actions.fetchLocationsAction.mockRejectedValueOnce(new Error("red"));
    render(<POSPage />);
    await screen.findByText(/no pudimos cargar las tiendas/i);
    fireEvent.click(screen.getByRole("button", { name: /reintentar/i }));
    await screen.findByDisplayValue("Centro");
  });

  it("fetchLocationsAction falla y el reintento carga: el aviso de tiendas se quita", async () => {
    actions.fetchLocationsAction.mockRejectedValueOnce(new Error("red"));
    render(<POSPage />);
    await screen.findByText("No pudimos cargar las tiendas. Revisa tu conexión.");
    fireEvent.click(screen.getByRole("button", { name: /reintentar/i }));
    await screen.findByDisplayValue("Centro");
    // El aviso se quita en un efecto: con React 19 puede llegar un tick después.
    await waitFor(() =>
      expect(screen.queryByText("No pudimos cargar las tiendas. Revisa tu conexión.")).toBeNull(),
    );
  });

  it("sin sesión: aviso con enlace a iniciar sesión", () => {
    session.value = { data: null, status: "unauthenticated" };
    render(<POSPage />);
    expect(screen.getByRole("link", { name: /iniciar sesión/i })).toHaveAttribute("href", "/login");
  });

  it("cargando sesión: estado de carga accesible", () => {
    session.value = { data: null, status: "loading" };
    render(<POSPage />);
    expect(screen.getByRole("status")).toHaveTextContent("Cargando…");
  });
});
