package app.library.entity.library.simple;

import app.library.entity.library.LibrarySeat;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@AllArgsConstructor
@NoArgsConstructor
public class SeatSimple {
    private String seatId;
    private String name;

    public SeatSimple(LibrarySeat librarySeat) {
        this.seatId = librarySeat.getSeatId();
        this.name = librarySeat.getName();
    }
}
