"use client";

import { useMemo, useState } from "react";
import { usePro } from "@/lib/billing/ProProvider";

type UseFileUploadOptions = {
  multiple: boolean;
  maxSizeMB?: number;
  accept?: string;
  onFilesSelected?: (files: File[]) => void;
};

const mimeByExtension: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  gif: "image/gif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  pdf: "application/pdf",
  png: "image/png",
  webp: "image/webp",
};

function isAcceptedFile(file: File, accept: string) {
  const tokens = accept.split(",").map((token) => token.trim().toLowerCase()).filter(Boolean);
  if (!tokens.length || tokens.includes("*/*")) return true;

  const extension = file.name.split(".").at(-1)?.toLowerCase() ?? "";
  const fileType = file.type.toLowerCase() || mimeByExtension[extension] || "";
  return tokens.some((token) => {
    if (token.startsWith(".")) return `.${extension}` === token;
    if (token.endsWith("/*")) return fileType.startsWith(token.slice(0, -1));
    return fileType === token;
  });
}

async function hasPdfSignature(file: File) {
  const prefix = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  return new TextDecoder("latin1").decode(prefix).includes("%PDF-");
}

export function useFileUpload({
  multiple,
  maxSizeMB = 100,
  accept = "application/pdf",
  onFilesSelected,
}: UseFileUploadOptions) {
  const { isPro } = usePro();
  const effectiveMaxSizeMB = isPro ? maxSizeMB : Math.min(maxSizeMB, 10);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);

  const maxSizeBytes = useMemo(() => effectiveMaxSizeMB * 1024 * 1024, [effectiveMaxSizeMB]);

  const validateFiles = async (incomingFiles: File[]) => {
    if (!incomingFiles.length) {
      return [];
    }

    const normalizedFiles = multiple ? incomingFiles : incomingFiles.slice(0, 1);
    const oversized = normalizedFiles.find((file) => file.size > maxSizeBytes);
    if (oversized) {
      throw new Error(`${oversized.name} exceeds the ${effectiveMaxSizeMB} MB size limit.`);
    }

    const unsupported = normalizedFiles.find((file) => !isAcceptedFile(file, accept));
    if (unsupported) {
      throw new Error(`“${unsupported.name}” is not a supported file type. Choose a file matching ${accept}.`);
    }

    if (accept.toLowerCase().includes("application/pdf")) {
      for (const file of normalizedFiles) {
        if (!(await hasPdfSignature(file))) {
          throw new Error(`“${file.name}” does not appear to be a valid PDF. Choose an uncorrupted PDF file.`);
        }
      }
    }

    return normalizedFiles;
  };

  const handleFiles = async (input: FileList | File[] | null) => {
    try {
      const files = await validateFiles(Array.from(input ?? []));
      if (!files.length) {
        return [];
      }
      setError(null);
      setSelectedFiles(files);
      onFilesSelected?.(files);
      return files;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to use the selected files.";
      setError(message);
      return [];
    }
  };

  return {
    selectedFiles,
    error,
    setError,
    setSelectedFiles,
    handleFiles,
    effectiveMaxSizeMB,
  };
}
