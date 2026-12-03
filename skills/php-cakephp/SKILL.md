---
name: php-cakephp
description: PHP and CakePHP coding conventions — testing patterns, code style, and framework-native approaches. Use when working with PHP files, CakePHP controllers, models, entities, commands, or PHPUnit tests.
---

# PHP / CakePHP Conventions

## Testing
- For behaviour changes, add or update the smallest failing PHPUnit or integration test first, then implement until it passes.
- Use `assertSame()` over `assertTrue($x === 'y')` — strict equality, not loose.
- Use `assertArrayHasKey()` over `assertTrue(isset($arr['key']))`.
- Always set up CSRF/security tokens for POST request tests.
- Verify both HTTP response and database state in integration tests.

## Code style
- Follow PSR-12. Use strict types: `declare(strict_types=1);`.
- Annotate every parameter, return type, and property explicitly; add PHPDoc generics/shapes (e.g. `list<string>`, `array<string, int>`) where native PHP types cannot express element types.
- Forbid `mixed` (and untyped signatures) unless required by parent/interface parameter contravariance or genuinely arbitrary values (e.g. `unserialize()`, `json_decode(..., true)`). When an interface declares `: mixed` return, keep the narrower covariant concrete return type.
- Do not silence type errors with `@phpstan-ignore` or broad casts; fix the underlying type or narrow at the boundary.
- Use CakePHP conventions: Table classes for queries, Entity classes for domain logic, virtual properties for computed fields.
- Prefer `$this->fetchTable('TableName')` over direct instantiation or deprecated `TableRegistry` calls.
- Use CakePHP's built-in validation and build rules over manual checks.

## Commands
- Test: `composer test` or `./vendor/bin/phpunit`
- Single test: `./vendor/bin/phpunit tests/TestCase/Path/ToTest.php`
- Lint: `composer cs-check` or `./vendor/bin/phpcs`
- Fix: `composer cs-fix` or `./vendor/bin/phpcbf`
- Static analysis: `composer stan` or `./vendor/bin/phpstan analyse`
