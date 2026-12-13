"use client";

import { RotateCcw, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  buildNetworkPageHref,
  BUSINESS_TYPES,
  type BusinessNetworkFilters,
  type BusinessType,
  formatBusinessTypeLabel,
  formatCapabilityLabel,
  hasActiveNetworkFilters,
} from "@/lib/business-network";

export interface NetworkFiltersProps {
  filters: BusinessNetworkFilters;
  availableCategories: string[];
}

export function NetworkFilters({
  filters,
  availableCategories,
}: NetworkFiltersProps) {
  const router = useRouter();
  const [searchValue, setSearchValue] = useState(filters.q);

  const activeFilters = hasActiveNetworkFilters(filters);

  function navigateWith(next: Partial<BusinessNetworkFilters>) {
    const merged = {
      q: (next.q ?? searchValue).trim(),
      businessType: next.businessType ?? filters.businessType,
      category: next.category ?? filters.category,
    };
    router.push(buildNetworkPageHref(merged, 1));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigateWith({ q: searchValue });
  }

  const selectClass =
    "h-12 md:h-10 w-full rounded-lg border border-[#52635E]/40 bg-surface px-3 text-sm text-text-primary transition-colors duration-150 motion-reduce:transition-none focus-visible:border-signal-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-teal/20";

  return (
    <form
      onSubmit={handleSubmit}
      role="search"
      aria-label="Filter business network"
      className="rounded-xl border border-border bg-surface p-4 shadow-[var(--sparvia-shadow-surface)]"
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
        <div className="md:col-span-5">
          <label
            htmlFor="network-search"
            className="mb-1.5 block text-xs font-medium text-text-secondary"
          >
            Business name or location
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-text-secondary"
              aria-hidden="true"
            />
            <Input
              id="network-search"
              name="q"
              type="search"
              value={searchValue}
              onChange={(event) => setSearchValue(event.target.value)}
              placeholder="Search name, industrial area, or city"
              className="pl-9"
            />
          </div>
        </div>

        <div className="sm:grid-cols-2 md:col-span-3">
          <label
            htmlFor="network-type"
            className="mb-1.5 block text-xs font-medium text-text-secondary"
          >
            Business type
          </label>
          <select
            id="network-type"
            name="type"
            value={filters.businessType}
            onChange={(event) =>
              navigateWith({
                businessType: event.target.value as BusinessType | "all",
              })
            }
            className={selectClass}
          >
            <option value="all">All types</option>
            {BUSINESS_TYPES.map((type) => (
              <option key={type} value={type}>
                {formatBusinessTypeLabel(type)}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <label
            htmlFor="network-category"
            className="mb-1.5 block text-xs font-medium text-text-secondary"
          >
            Capability
          </label>
          <select
            id="network-category"
            name="category"
            value={filters.category}
            onChange={(event) => navigateWith({ category: event.target.value })}
            className={selectClass}
          >
            <option value="all">All categories</option>
            {availableCategories.map((category) => (
              <option key={category} value={category}>
                {formatCapabilityLabel(category)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 md:col-span-2 md:justify-end">
          <Button
            type="submit"
            variant="primary"
            className="h-12 flex-1 md:h-10 md:flex-initial"
          >
            Filter
          </Button>
          {activeFilters ? (
            <Link
              href="/network"
              onClick={() => setSearchValue("")}
              aria-label="Reset network filters"
              className={buttonVariants({
                variant: "secondary",
                className: "h-12 md:h-10",
              })}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset</span>
            </Link>
          ) : null}
        </div>
      </div>
    </form>
  );
}
