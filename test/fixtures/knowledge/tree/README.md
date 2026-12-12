# Fixture tree for the knowledge tests
Files or directories whose name starts with "dot-" are renamed to "." + rest when the test copies the tree to a temp dir
(git cannot hold nested .git directories). Symlinks (loop, escape, secret link) are created by the test.
