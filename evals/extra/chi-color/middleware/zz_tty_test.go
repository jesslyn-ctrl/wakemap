package middleware

// The logger only uses color on a terminal, so without this the project's own test cannot fail.
func init() { IsTTY = true }
