import { AlertCircle, RefreshCw, ServerOff } from "lucide-react";
import { Button } from "@/components/ui/button";

interface EndpointUnavailableStateProps {
  endpoint: string;
  title: string;
  description: string;
  isUnavailable: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  isRetrying?: boolean;
}

export function EndpointUnavailableState({
  endpoint,
  title,
  description,
  isUnavailable,
  errorMessage,
  onRetry,
  isRetrying = false,
}: EndpointUnavailableStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[8px] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-5 py-8 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
        {isUnavailable ? (
          <ServerOff className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
        ) : (
          <AlertCircle className="h-4 w-4 text-[var(--status-danger)]" aria-hidden="true" />
        )}
      </div>
      <p className="mt-3 text-xs font-semibold text-[var(--text-primary)]">{title}</p>
      <p className="mt-1 max-w-md text-[11px] leading-relaxed text-[var(--text-secondary)]">
        {isUnavailable ? description : errorMessage ?? description}
      </p>
      <p className="mt-2 rounded bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
        {endpoint}
      </p>
      {onRetry && (
        <Button
          variant="outline"
          size="sm"
          className="mt-3.5"
          onClick={onRetry}
          isLoading={isRetrying}
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          Retry
        </Button>
      )}
    </div>
  );
}
