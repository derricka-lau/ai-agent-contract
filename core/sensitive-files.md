# Sensitive File Policy

Never read, display, edit, diff, summarise, copy, or log protected file contents, even via computed paths. Rules are case-insensitive. Literal filename mentions and safe template copies are allowed.

<!-- GENERATED: sensitive-file-patterns -->

If asked to access a protected file, refuse briefly and offer a safe alternative (environment-variable override, redacted example, or safe template).
