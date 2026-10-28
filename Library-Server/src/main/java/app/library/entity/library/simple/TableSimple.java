package app.library.entity.library.simple;

import app.library.entity.library.LibrarySeat;
import app.library.entity.library.LibraryTable;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@AllArgsConstructor
@NoArgsConstructor
public class TableSimple {
    private String tableId;
    private String name;

    public TableSimple(LibraryTable libraryTable) {
        this.tableId = libraryTable.getTableId();
        this.name = libraryTable.getName();
    }
}
