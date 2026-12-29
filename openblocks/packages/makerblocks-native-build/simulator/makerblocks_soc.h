// The chip of the header bundle that extensions are compiled with for the simulator: the GPIO registers nrf.h works
// with are functions of the simulator there (src/native.ts of @makerblocks/simulator).
// SPDX-License-Identifier: MIT
#ifndef MAKERBLOCKS_SOC_SIMULATOR
#define MAKERBLOCKS_SOC_SIMULATOR 1

#include <stdint.h>

extern "C" uint32_t makerblocks_register_read(uint32_t offset);
extern "C" void makerblocks_register_write(uint32_t offset, uint32_t value);

namespace spnrf {
struct SimulatedRegister {
    uint32_t offset;
    operator uint32_t() const { return makerblocks_register_read(offset); }
    SimulatedRegister &operator=(uint32_t value) {
        makerblocks_register_write(offset, value);
        return *this;
    }
};
} // namespace spnrf
#define SPNRF_GPIO_REG(offset) (spnrf::SimulatedRegister{offset})

#endif
