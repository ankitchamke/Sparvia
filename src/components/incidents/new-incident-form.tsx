"use client";

import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { cn } from "@/lib/cn";
import {
  type DateTimeShortcut,
  getReadableTimezoneLabel,
} from "@/lib/datetime-picker";
import {
  COLLECTION_PREFERENCE_OPTIONS,
  COMPONENT_CATEGORY_OPTIONS,
  type ComponentCategory,
  ELECTRICAL_PHASE_OPTIONS,
  MAX_CLOCK_SKEW_MS,
  MAX_DOWNTIME_HISTORY_MS,
  URGENCY_OPTIONS,
  validateCreateIncidentPayload,
  type ValidationFieldErrors,
} from "@/lib/incidents";

export interface NewIncidentFormProps {
  initialNowIso: string;
  initialRequiredByIso: string;
}

interface CustomSpecRow {
  id: number;
  key: string;
  value: string;
}

const subscribeNoop = () => () => {};

const ELECTRICAL_CATEGORIES = new Set<ComponentCategory>([
  "drives",
  "motors",
  "switchgear",
  "plc",
  "sensors",
  "pumps",
]);

const ELECTRICAL_PHASE_VALUE_SET = new Set<string>(
  ELECTRICAL_PHASE_OPTIONS.map((opt) => opt.value).filter(Boolean),
);

const REQUIRED_BY_SHORTCUTS: readonly DateTimeShortcut[] = [
  { id: "30m", label: "In 30 minutes", offsetMinutes: 30 },
  { id: "1h", label: "In 1 hour", offsetMinutes: 60 },
  { id: "2h", label: "In 2 hours", offsetMinutes: 120 },
  { id: "4h", label: "In 4 hours", offsetMinutes: 240 },
];

const DOWNTIME_START_SHORTCUTS: readonly DateTimeShortcut[] = [
  { id: "now", label: "Now", offsetMinutes: 0 },
  { id: "15m", label: "15 minutes ago", offsetMinutes: -15 },
  { id: "30m", label: "30 minutes ago", offsetMinutes: -30 },
  { id: "1h", label: "1 hour ago", offsetMinutes: -60 },
];

export function NewIncidentForm({
  initialNowIso,
  initialRequiredByIso,
}: NewIncidentFormProps) {
  const router = useRouter();
  const isClient = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const submissionIdRef = useRef<string | null>(null);
  const nextRowIdRef = useRef(1);

  // Section 1: Incident information
  const [machineName, setMachineName] = useState("");
  const [productionLine, setProductionLine] = useState("");
  const [description, setDescription] = useState("");

  // Section 2: Component identification
  const [componentName, setComponentName] = useState("");
  const [category, setCategory] = useState<ComponentCategory | "">("");
  const [manufacturer, setManufacturer] = useState("");
  const [partNumber, setPartNumber] = useState("");
  const [ratedPower, setRatedPower] = useState("");
  const [voltage, setVoltage] = useState("");
  const [electricalPhase, setElectricalPhase] = useState("");
  const [customSpecs, setCustomSpecs] = useState<CustomSpecRow[]>([]);

  // Section 3: Sourcing requirements
  const [quantityInput, setQuantityInput] = useState("1");
  const [urgency, setUrgency] = useState<"normal" | "critical">("normal");
  const [requiredByOverride, setRequiredByOverride] = useState<string | null>(
    null,
  );
  const [collectionPreference, setCollectionPreference] = useState<
    "either" | "collection" | "delivery"
  >("either");
  const [acceptAlternatives, setAcceptAlternatives] = useState(true);

  // Section 4: Operational impact
  const [downtimeStartOverride, setDowntimeStartOverride] = useState<
    string | null
  >(null);
  const [downtimeRateInr, setDowntimeRateInr] = useState("");

  // Form submission & errors
  const [fieldErrors, setFieldErrors] = useState<ValidationFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const requiredByIso =
    requiredByOverride ?? (isClient ? initialRequiredByIso : "");
  const downtimeStartedAtIso =
    downtimeStartOverride ?? (isClient ? initialNowIso : "");
  const tzLabel = isClient ? getReadableTimezoneLabel() : "local time";
  const showElectricalFields =
    category !== "" && ELECTRICAL_CATEGORIES.has(category);

  function handleCategoryChange(nextValue: ComponentCategory | "") {
    resetSubmissionIdOnEdit();
    clearFieldError("category");

    const nextIsElectrical =
      nextValue !== "" && ELECTRICAL_CATEGORIES.has(nextValue);

    if (!nextIsElectrical) {
      // Preserve any previously entered electrical specs as custom specification rows
      const pendingPromotions: Array<[string, string]> = [];
      if (ratedPower.trim()) {
        pendingPromotions.push(["rated_power", ratedPower.trim()]);
      }
      if (voltage.trim()) {
        pendingPromotions.push(["voltage", voltage.trim()]);
      }
      if (electricalPhase.trim()) {
        pendingPromotions.push(["electrical_phase", electricalPhase.trim()]);
      }

      if (pendingPromotions.length > 0) {
        setCustomSpecs((prev) => {
          const existingKeys = new Set(prev.map((row) => row.key.trim()));
          const additions: CustomSpecRow[] = [];
          for (const [k, v] of pendingPromotions) {
            if (!existingKeys.has(k)) {
              additions.push({ id: nextRowIdRef.current++, key: k, value: v });
            }
          }
          return additions.length > 0 ? [...prev, ...additions] : prev;
        });
        setRatedPower("");
        setVoltage("");
        setElectricalPhase("");
      }
    } else {
      // Restore previously preserved electrical specs from custom rows if empty
      const remainingRows: CustomSpecRow[] = [];
      for (const row of customSpecs) {
        const key = row.key.trim();
        const val = row.value.trim();
        if (key === "rated_power" && !ratedPower.trim() && val) {
          setRatedPower(val);
        } else if (key === "voltage" && !voltage.trim() && val) {
          setVoltage(val);
        } else if (
          key === "electrical_phase" &&
          !electricalPhase.trim() &&
          ELECTRICAL_PHASE_VALUE_SET.has(val)
        ) {
          setElectricalPhase(val);
        } else {
          remainingRows.push(row);
        }
      }
      if (remainingRows.length !== customSpecs.length) {
        setCustomSpecs(remainingRows);
      }
    }

    setCategory(nextValue);
  }

  function clearFieldError(key: string) {
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }

  function resetSubmissionIdOnEdit() {
    // Allow new submission ID only when recovering from conflict; normal network
    // retries preserve the current submission ID until payload changes.
    submissionIdRef.current = null;
  }

  function addSpecRow() {
    const id = nextRowIdRef.current++;
    setCustomSpecs((prev) => [...prev, { id, key: "", value: "" }]);
  }

  function updateSpecRow(id: number, field: "key" | "value", val: string) {
    resetSubmissionIdOnEdit();
    clearFieldError("technicalSpecs");
    setCustomSpecs((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: val } : row)),
    );
  }

  function removeSpecRow(id: number) {
    resetSubmissionIdOnEdit();
    clearFieldError("technicalSpecs");
    setCustomSpecs((prev) => prev.filter((row) => row.id !== id));
  }

  function focusErrorSummary() {
    setTimeout(() => {
      errorSummaryRef.current?.focus();
    }, 0);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    setSubmitError(null);

    const specs: Record<string, string> = {};
    if (ratedPower.trim()) specs.rated_power = ratedPower.trim();
    if (voltage.trim()) specs.voltage = voltage.trim();
    if (electricalPhase.trim()) specs.electrical_phase = electricalPhase.trim();

    for (const row of customSpecs) {
      const k = row.key.trim();
      const v = row.value.trim();
      if (!k && !v) continue;
      if (!k || !v) {
        setFieldErrors({
          technicalSpecs:
            "Complete both the specification name and value, or remove the incomplete row.",
        });
        setSubmitError("Please review the highlighted fields and try again.");
        focusErrorSummary();
        return;
      }
      specs[k] = v;
    }

    const parsedQuantity = Number(quantityInput.trim());
    const clientSubmissionId =
      submissionIdRef.current ?? (submissionIdRef.current = crypto.randomUUID());

    const payload = {
      clientSubmissionId,
      machineName: machineName.trim() || null,
      productionLine: productionLine.trim() || null,
      description: description.trim() || null,
      componentName: componentName.trim(),
      category: category || undefined,
      manufacturer: manufacturer.trim() || null,
      partNumber: partNumber.trim() || null,
      technicalSpecs: specs,
      quantity: Number.isFinite(parsedQuantity) ? parsedQuantity : NaN,
      urgency,
      collectionPreference,
      acceptAlternatives,
      requiredByIso,
      downtimeStartedAtIso,
      downtimeRateInr: downtimeRateInr.trim() || null,
    };

    const clientCheck = validateCreateIncidentPayload(payload);
    if (!clientCheck.ok) {
      setFieldErrors(clientCheck.fieldErrors);
      setSubmitError(clientCheck.message);
      focusErrorSummary();
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/incidents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = (await response.json().catch(() => null)) as {
        error?: string;
        code?: string;
        fieldErrors?: ValidationFieldErrors;
        incident?: { id: string; reference: string };
      } | null;

      if (!response.ok) {
        if (body?.code === "IDEMPOTENCY_KEY_CONFLICT") {
          submissionIdRef.current = null;
        }
        if (body?.fieldErrors) {
          setFieldErrors(body.fieldErrors);
        }
        setSubmitError(
          body?.error ??
            "Unable to create the emergency request. Review your entries and retry.",
        );
        setIsSubmitting(false);
        focusErrorSummary();
        return;
      }

      if (!body?.incident?.id) {
        setSubmitError(
          "Unexpected server response after creating the incident. Check Operations before retrying.",
        );
        setIsSubmitting(false);
        focusErrorSummary();
        return;
      }

      router.push(`/incidents/${body.incident.id}?created=1`);
      router.refresh();
    } catch {
      setSubmitError(
        "Network error while submitting your emergency request. Your form entries have been preserved; retry to safely avoid duplicate creation.",
      );
      setIsSubmitting(false);
      focusErrorSummary();
    }
  }

  const labelClass = "mb-1.5 block text-[13px] font-medium text-text-primary";
  const helpClass = "mt-1 text-xs text-text-secondary";
  const errorClass = "mt-1 text-xs font-medium text-status-critical-fg";
  const selectClass =
    "h-12 md:h-10 w-full rounded-lg border border-[#52635E]/40 bg-surface px-3 text-sm text-text-primary transition-colors duration-150 motion-reduce:transition-none focus-visible:border-signal-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-teal/20 aria-[invalid=true]:border-status-critical-fg aria-[invalid=true]:focus-visible:ring-status-critical-fg/20";

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      {submitError ? (
        <div ref={errorSummaryRef} tabIndex={-1} className="focus:outline-none">
          <ErrorState
            variant="critical"
            title="Unable to Submit Emergency Request"
            description={submitError}
          />
        </div>
      ) : null}

      {/* Section 1: Incident Information */}
      <Panel aria-labelledby="section-incident-info">
        <PanelHeader>
          <SectionHeader
            headingId="section-incident-info"
            title="Incident Information"
            description="Identify the affected equipment and describe the failure."
          />
        </PanelHeader>
        <PanelContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="machineName" className={labelClass}>
                Machine or equipment{" "}
                <span className="font-normal text-text-secondary">
                  (optional)
                </span>
              </label>
              <Input
                id="machineName"
                name="machineName"
                value={machineName}
                onChange={(e) => {
                  resetSubmissionIdOnEdit();
                  clearFieldError("machineName");
                  setMachineName(e.target.value);
                }}
                placeholder="e.g. CNC machining centre"
                maxLength={120}
                aria-invalid={Boolean(fieldErrors.machineName)}
                aria-describedby={
                  fieldErrors.machineName ? "machineName-error" : undefined
                }
              />
              {fieldErrors.machineName ? (
                <p id="machineName-error" className={errorClass}>
                  {fieldErrors.machineName}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="productionLine" className={labelClass}>
                Production line{" "}
                <span className="font-normal text-text-secondary">
                  (optional)
                </span>
              </label>
              <Input
                id="productionLine"
                name="productionLine"
                value={productionLine}
                onChange={(e) => {
                  resetSubmissionIdOnEdit();
                  clearFieldError("productionLine");
                  setProductionLine(e.target.value);
                }}
                placeholder="e.g. Line 02 — Precision Machining"
                maxLength={120}
                aria-invalid={Boolean(fieldErrors.productionLine)}
                aria-describedby={
                  fieldErrors.productionLine ? "productionLine-error" : undefined
                }
              />
              {fieldErrors.productionLine ? (
                <p id="productionLine-error" className={errorClass}>
                  {fieldErrors.productionLine}
                </p>
              ) : null}
            </div>
          </div>

          <div>
            <label htmlFor="description" className={labelClass}>
              Problem description{" "}
              <span className="font-normal text-text-secondary">
                (optional)
              </span>
            </label>
            <textarea
              id="description"
              name="description"
              rows={3}
              value={description}
              onChange={(e) => {
                resetSubmissionIdOnEdit();
                clearFieldError("description");
                setDescription(e.target.value);
              }}
              maxLength={2000}
              placeholder="Briefly note the failure symptoms, fault code, or mounting constraints."
              aria-invalid={Boolean(fieldErrors.description)}
              aria-describedby={
                fieldErrors.description ? "description-error" : undefined
              }
              className="w-full rounded-lg border border-[#52635E]/40 bg-surface px-3 py-2.5 text-sm text-text-primary placeholder:text-text-secondary/70 transition-colors duration-150 motion-reduce:transition-none focus-visible:border-signal-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-teal/20 aria-[invalid=true]:border-status-critical-fg"
            />
            {fieldErrors.description ? (
              <p id="description-error" className={errorClass}>
                {fieldErrors.description}
              </p>
            ) : null}
          </div>
        </PanelContent>
      </Panel>

      {/* Section 2: Component Identification */}
      <Panel aria-labelledby="section-component-id">
        <PanelHeader>
          <SectionHeader
            headingId="section-component-id"
            title="Component Identification"
            description="Provide known part identifiers and structured specifications. Leave manufacturer or part number blank if unknown."
          />
        </PanelHeader>
        <PanelContent className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="componentName" className={labelClass}>
                Component name <span className="text-status-critical-fg">*</span>
              </label>
              <Input
                id="componentName"
                name="componentName"
                required
                value={componentName}
                onChange={(e) => {
                  resetSubmissionIdOnEdit();
                  clearFieldError("componentName");
                  setComponentName(e.target.value);
                }}
                placeholder="e.g. Variable-frequency drive"
                maxLength={160}
                aria-invalid={Boolean(fieldErrors.componentName)}
                aria-describedby={
                  fieldErrors.componentName ? "componentName-error" : undefined
                }
              />
              {fieldErrors.componentName ? (
                <p id="componentName-error" className={errorClass}>
                  {fieldErrors.componentName}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="category" className={labelClass}>
                Component category{" "}
                <span className="text-status-critical-fg">*</span>
              </label>
              <select
                id="category"
                name="category"
                required
                value={category}
                onChange={(e) =>
                  handleCategoryChange(e.target.value as ComponentCategory | "")
                }
                aria-invalid={Boolean(fieldErrors.category)}
                aria-describedby={
                  fieldErrors.category ? "category-error" : undefined
                }
                className={selectClass}
              >
                <option value="">Select component category</option>
                {COMPONENT_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {fieldErrors.category ? (
                <p id="category-error" className={errorClass}>
                  {fieldErrors.category}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="manufacturer" className={labelClass}>
                Manufacturer{" "}
                <span className="font-normal text-text-secondary">
                  (optional)
                </span>
              </label>
              <Input
                id="manufacturer"
                name="manufacturer"
                value={manufacturer}
                onChange={(e) => {
                  resetSubmissionIdOnEdit();
                  clearFieldError("manufacturer");
                  setManufacturer(e.target.value);
                }}
                placeholder="e.g. SP Industrial"
                maxLength={120}
                aria-invalid={Boolean(fieldErrors.manufacturer)}
                aria-describedby={
                  fieldErrors.manufacturer
                    ? "manufacturer-error"
                    : "manufacturer-help"
                }
              />
              {fieldErrors.manufacturer ? (
                <p id="manufacturer-error" className={errorClass}>
                  {fieldErrors.manufacturer}
                </p>
              ) : (
                <p id="manufacturer-help" className={helpClass}>
                  Leave blank if unknown.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="partNumber" className={labelClass}>
                Part number{" "}
                <span className="font-normal text-text-secondary">
                  (optional)
                </span>
              </label>
              <Input
                id="partNumber"
                name="partNumber"
                value={partNumber}
                onChange={(e) => {
                  resetSubmissionIdOnEdit();
                  clearFieldError("partNumber");
                  setPartNumber(e.target.value);
                }}
                placeholder="e.g. SP-VFD-075"
                maxLength={80}
                className="font-mono"
                aria-invalid={Boolean(fieldErrors.partNumber)}
                aria-describedby={
                  fieldErrors.partNumber
                    ? "partNumber-error"
                    : "partNumber-help"
                }
              />
              {fieldErrors.partNumber ? (
                <p id="partNumber-error" className={errorClass}>
                  {fieldErrors.partNumber}
                </p>
              ) : (
                <p id="partNumber-help" className={helpClass}>
                  Leave blank if unknown.
                </p>
              )}
            </div>
          </div>

          {/* Structured Technical Specifications */}
          <div className="space-y-3 border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[13px] font-semibold text-text-primary">
                  Technical Specifications{" "}
                  <span className="font-normal text-text-secondary">
                    (optional)
                  </span>
                </h3>
                <p className="text-xs text-text-secondary">
                  {showElectricalFields
                    ? "Include electrical ratings and units where applicable for supplier review."
                    : "Add key parameters and units using Add specification for supplier review."}
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={addSpecRow}
                disabled={customSpecs.length >= 17}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add specification
              </Button>
            </div>

            {showElectricalFields ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="spec-rated-power" className={labelClass}>
                    Rated power
                  </label>
                  <Input
                    id="spec-rated-power"
                    value={ratedPower}
                    onChange={(e) => {
                      resetSubmissionIdOnEdit();
                      clearFieldError("technicalSpecs");
                      setRatedPower(e.target.value);
                    }}
                    placeholder="e.g. 7.5 kW"
                    maxLength={120}
                  />
                </div>

                <div>
                  <label htmlFor="spec-voltage" className={labelClass}>
                    Input voltage
                  </label>
                  <Input
                    id="spec-voltage"
                    value={voltage}
                    onChange={(e) => {
                      resetSubmissionIdOnEdit();
                      clearFieldError("technicalSpecs");
                      setVoltage(e.target.value);
                    }}
                    placeholder="e.g. 415 V"
                    maxLength={120}
                  />
                </div>

                <div>
                  <label htmlFor="spec-phase" className={labelClass}>
                    Electrical phase
                  </label>
                  <select
                    id="spec-phase"
                    value={electricalPhase}
                    onChange={(e) => {
                      resetSubmissionIdOnEdit();
                      clearFieldError("technicalSpecs");
                      setElectricalPhase(e.target.value);
                    }}
                    className={selectClass}
                  >
                    {ELECTRICAL_PHASE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : null}

            {customSpecs.length > 0 ? (
              <div className="space-y-2.5 pt-1">
                {customSpecs.map((row, index) => (
                  <div
                    key={row.id}
                    className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-canvas/50 p-2.5 sm:grid-cols-12 sm:items-center sm:border-0 sm:bg-transparent sm:p-0"
                  >
                    <div className="sm:col-span-5">
                      <Input
                        aria-label={`Custom specification ${index + 1} name`}
                        value={row.key}
                        onChange={(e) =>
                          updateSpecRow(row.id, "key", e.target.value)
                        }
                        placeholder="Parameter (e.g. enclosure)"
                        maxLength={50}
                      />
                    </div>
                    <div className="sm:col-span-6">
                      <Input
                        aria-label={`Custom specification ${index + 1} value`}
                        value={row.value}
                        onChange={(e) =>
                          updateSpecRow(row.id, "value", e.target.value)
                        }
                        placeholder="Value (e.g. IP54)"
                        maxLength={120}
                      />
                    </div>
                    <div className="flex justify-end sm:col-span-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeSpecRow(row.id)}
                        aria-label={`Remove specification ${index + 1}`}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {fieldErrors.technicalSpecs ? (
              <p className={errorClass}>{fieldErrors.technicalSpecs}</p>
            ) : null}
          </div>
        </PanelContent>
      </Panel>

      {/* Section 3: Sourcing Requirements */}
      <Panel aria-labelledby="section-sourcing-req">
        <PanelHeader>
          <SectionHeader
            headingId="section-sourcing-req"
            title="Sourcing Requirements"
            description="Specify quantity, response urgency, arrival deadline, and substitute policy."
          />
        </PanelHeader>
        <PanelContent className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="quantity" className={labelClass}>
                Quantity required{" "}
                <span className="text-status-critical-fg">*</span>
              </label>
              <Input
                id="quantity"
                name="quantity"
                type="number"
                min={1}
                max={100000}
                step={1}
                required
                value={quantityInput}
                onChange={(e) => {
                  resetSubmissionIdOnEdit();
                  clearFieldError("quantity");
                  setQuantityInput(e.target.value);
                }}
                className="font-mono tabular-nums"
                aria-invalid={Boolean(fieldErrors.quantity)}
                aria-describedby={
                  fieldErrors.quantity ? "quantity-error" : undefined
                }
              />
              {fieldErrors.quantity ? (
                <p id="quantity-error" className={errorClass}>
                  {fieldErrors.quantity}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="collectionPreference" className={labelClass}>
                Collection / delivery preference{" "}
                <span className="text-status-critical-fg">*</span>
              </label>
              <select
                id="collectionPreference"
                name="collectionPreference"
                value={collectionPreference}
                onChange={(e) => {
                  resetSubmissionIdOnEdit();
                  clearFieldError("collectionPreference");
                  setCollectionPreference(
                    e.target.value as "either" | "collection" | "delivery",
                  );
                }}
                className={selectClass}
              >
                {COLLECTION_PREFERENCE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Urgency Radio Cards */}
          <fieldset className="space-y-2">
            <legend className={labelClass}>
              Urgency level <span className="text-status-critical-fg">*</span>
            </legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {URGENCY_OPTIONS.map((opt) => {
                const selected = urgency === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-lg border p-3.5 transition-colors duration-150 motion-reduce:transition-none",
                      selected
                        ? opt.value === "critical"
                          ? "border-status-critical-fg/50 bg-status-critical-bg/40"
                          : "border-signal-teal bg-signal-teal/5"
                        : "border-border bg-surface hover:bg-canvas/60",
                    )}
                  >
                    <input
                      type="radio"
                      name="urgency"
                      value={opt.value}
                      checked={selected}
                      onChange={() => {
                        resetSubmissionIdOnEdit();
                        clearFieldError("urgency");
                        setUrgency(opt.value);
                      }}
                      className="mt-1 h-4 w-4 accent-signal-teal"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <span className="flex items-center gap-1.5 text-sm font-medium text-text-primary">
                        {opt.value === "critical" ? (
                          <AlertTriangle
                            className="h-3.5 w-3.5 text-status-critical-fg"
                            aria-hidden="true"
                          />
                        ) : null}
                        <span>{opt.label}</span>
                      </span>
                      <span className="block text-xs text-text-secondary">
                        {opt.hint}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div>
            <label htmlFor="requiredBy" className={labelClass}>
              Required arrival date & time{" "}
              <span className="text-status-critical-fg">*</span>
            </label>
            <DateTimePicker
              id="requiredBy"
              value={requiredByIso}
              onChange={(nextIso) => {
                resetSubmissionIdOnEdit();
                clearFieldError("requiredByIso");
                setRequiredByOverride(nextIso);
              }}
              ariaLabel="Required arrival date and time"
              ariaDescribedBy={
                fieldErrors.requiredByIso
                  ? "requiredBy-error"
                  : "requiredBy-help"
              }
              invalid={Boolean(fieldErrors.requiredByIso)}
              required
              minDate={() => {
                const nowBoundary = Date.now() + 1_000;
                const downtimeMs = downtimeStartedAtIso
                  ? Date.parse(downtimeStartedAtIso)
                  : NaN;
                const minMs = Number.isFinite(downtimeMs)
                  ? Math.max(nowBoundary, downtimeMs + 1_000)
                  : nowBoundary;
                return new Date(minMs);
              }}
              boundsMessages={{
                min: "Required arrival must be in the future and after the downtime start time.",
              }}
              shortcuts={REQUIRED_BY_SHORTCUTS}
              className="sm:max-w-sm"
            />
            {fieldErrors.requiredByIso ? (
              <p id="requiredBy-error" className={errorClass}>
                {fieldErrors.requiredByIso}
              </p>
            ) : (
              <p id="requiredBy-help" className={helpClass}>
                Target arrival deadline in {tzLabel}.
              </p>
            )}
          </div>

          <div className="border-t border-border pt-4">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                name="acceptAlternatives"
                checked={acceptAlternatives}
                onChange={(e) => {
                  resetSubmissionIdOnEdit();
                  setAcceptAlternatives(e.target.checked);
                }}
                className="mt-0.5 h-4 w-4 rounded border-border accent-signal-teal"
              />
              <span className="space-y-0.5">
                <span className="block text-sm font-medium text-text-primary">
                  Allow suppliers to propose alternative components for review
                </span>
                <span className="block text-xs text-text-secondary">
                  Permits equivalent substitute offers during sourcing. Any
                  proposed alternative requires explicit human technical
                  compatibility approval before reservation.
                </span>
              </span>
            </label>
          </div>
        </PanelContent>
      </Panel>

      {/* Section 4: Operational Impact */}
      <Panel aria-labelledby="section-operational-impact">
        <PanelHeader>
          <SectionHeader
            headingId="section-operational-impact"
            title="Operational Impact"
            description="Record when downtime began and an optional hourly cost estimate."
          />
        </PanelHeader>
        <PanelContent>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="downtimeStartedAt" className={labelClass}>
                Downtime started{" "}
                <span className="text-status-critical-fg">*</span>
              </label>
              <DateTimePicker
                id="downtimeStartedAt"
                value={downtimeStartedAtIso}
                onChange={(nextIso) => {
                  resetSubmissionIdOnEdit();
                  clearFieldError("downtimeStartedAtIso");
                  setDowntimeStartOverride(nextIso);
                }}
                ariaLabel="Downtime start date and time"
                ariaDescribedBy={
                  fieldErrors.downtimeStartedAtIso
                    ? "downtimeStartedAt-error"
                    : "downtimeStartedAt-help"
                }
                invalid={Boolean(fieldErrors.downtimeStartedAtIso)}
                required
                minDate={() => new Date(Date.now() - MAX_DOWNTIME_HISTORY_MS)}
                maxDate={() => new Date(Date.now() + MAX_CLOCK_SKEW_MS)}
                boundsMessages={{
                  min: "Downtime start cannot be more than 30 days in the past.",
                  max: "Downtime start cannot be in the future.",
                }}
                shortcuts={DOWNTIME_START_SHORTCUTS}
              />
              {fieldErrors.downtimeStartedAtIso ? (
                <p id="downtimeStartedAt-error" className={errorClass}>
                  {fieldErrors.downtimeStartedAtIso}
                </p>
              ) : (
                <p id="downtimeStartedAt-help" className={helpClass}>
                  Adjust if the breakdown began earlier ({tzLabel}).
                </p>
              )}
            </div>

            <div>
              <label htmlFor="downtimeRateInr" className={labelClass}>
                Estimated downtime cost (₹ / hour){" "}
                <span className="font-normal text-text-secondary">
                  (optional)
                </span>
              </label>
              <Input
                id="downtimeRateInr"
                name="downtimeRateInr"
                type="text"
                inputMode="decimal"
                value={downtimeRateInr}
                onChange={(e) => {
                  resetSubmissionIdOnEdit();
                  clearFieldError("downtimeRateInr");
                  setDowntimeRateInr(e.target.value);
                }}
                placeholder="e.g. 12000 (leave blank if unknown)"
                className="font-mono tabular-nums"
                aria-invalid={Boolean(fieldErrors.downtimeRateInr)}
                aria-describedby={
                  fieldErrors.downtimeRateInr
                    ? "downtimeRateInr-error"
                    : "downtimeRateInr-help"
                }
              />
              {fieldErrors.downtimeRateInr ? (
                <p id="downtimeRateInr-error" className={errorClass}>
                  {fieldErrors.downtimeRateInr}
                </p>
              ) : (
                <p id="downtimeRateInr-help" className={helpClass}>
                  Operator estimate used later for downtime-aware offer
                  comparison. Blank keeps rate unavailable; enter 0 only if
                  cost is explicitly zero.
                </p>
              )}
            </div>
          </div>
        </PanelContent>
      </Panel>

      {/* Form Actions */}
      <div className="flex flex-col-reverse gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
        <Link
          href="/operations"
          className={buttonVariants({ variant: "secondary" })}
        >
          Cancel
        </Link>

        <Button type="submit" variant="primary" disabled={isSubmitting}>
          {isSubmitting
            ? "Creating emergency request..."
            : "Create emergency request"}
        </Button>
      </div>
    </form>
  );
}
