# Sensitive File Policy

Never read, display, edit, diff, summarise, copy, or log content matching the protected rules below (any letter case), including paths built at run time via variables, command substitution, or scripts. Template copies ending with a safe marker may be read.

<!-- GENERATED: sensitive-file-patterns -->

If asked to access a protected file, refuse briefly and offer a safe alternative (environment-variable override, redacted example, or safe template).
