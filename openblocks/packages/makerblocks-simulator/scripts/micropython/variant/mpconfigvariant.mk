# Asyncify lets a running program wait for the page in every browser, without shared memory.
JSFLAGS += -s ASYNCIFY -s ASYNCIFY_STACK_SIZE=65536 -s ALLOW_MEMORY_GROWTH -s ENVIRONMENT=web,worker
# FAT, for memory cards
MICROPY_VFS_FAT = 1
